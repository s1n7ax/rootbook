// Package store keeps Rootbook's records, sign-ins and push subscriptions in one
// SQLite file, and the photos next to it.
package store

import (
	"bufio"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"time"

	_ "modernc.org/sqlite" // the SQLite driver

	"github.com/s1n7ax/rootbook/internal/model"
)

const schema = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS records (
	collection TEXT NOT NULL,
	id         TEXT NOT NULL,
	seq        INTEGER NOT NULL,
	deleted    INTEGER NOT NULL DEFAULT 0,
	data       TEXT NOT NULL,
	PRIMARY KEY (collection, id)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS records_seq ON records (seq);
CREATE TABLE IF NOT EXISTS changes (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, seen_at TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS subscriptions (
	endpoint    TEXT PRIMARY KEY,
	p256dh      TEXT NOT NULL,
	auth        TEXT NOT NULL,
	session     TEXT NOT NULL REFERENCES sessions (token_hash) ON DELETE CASCADE,
	reminded_on TEXT NOT NULL DEFAULT ''
) STRICT;
`

// MaxPhoto is how many bytes a photo may have.
const MaxPhoto = 32 << 20

// Store is the data folder. Its methods are safe to call at the same time.
type Store struct {
	db     *sql.DB
	photos string
}

// Open opens the data folder and creates what is missing in it.
func Open(dir string) (*Store, error) {
	photos := filepath.Join(dir, "photos")
	if err := os.MkdirAll(photos, 0o700); err != nil {
		return nil, fmt.Errorf("make the data folder: %w", err)
	}
	dsn := "file:" + filepath.Join(dir, "rootbook.db") +
		"?_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=synchronous(FULL)&_pragma=foreign_keys(1)&_pragma=temp_store(MEMORY)&_txlock=immediate"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open the database: %w", err)
	}
	// One connection keeps every write in order, which is plenty for one person.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("prepare the database: %w", err)
	}
	s := &Store{db: db, photos: photos}
	if err := s.migrate(context.Background()); err != nil {
		db.Close()
		return nil, fmt.Errorf("bring the records up to date: %w", err)
	}
	return s, nil
}

// Close closes the database.
func (s *Store) Close() error { return s.db.Close() }

// Meta returns a stored value, or "" when there is none.
func (s *Store) Meta(ctx context.Context, key string) (string, error) {
	var v string
	err := s.db.QueryRowContext(ctx, `SELECT value FROM meta WHERE key = ?`, key).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return v, err
}

// SetMeta stores a value under a key.
func (s *Store) SetMeta(ctx context.Context, key, value string) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, key, value)
	return err
}

// DatabaseID names this database, so that a device notices when it talks to
// another one and loads everything again.
func (s *Store) DatabaseID(ctx context.Context) (string, error) {
	id, err := s.Meta(ctx, "database_id")
	if err != nil || id != "" {
		return id, err
	}
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	id = hex.EncodeToString(b)
	return id, s.SetMeta(ctx, "database_id", id)
}

// Since returns the records that changed after seq, deleted ones included, and
// the highest seq.
func (s *Store) Since(ctx context.Context, seq int64) ([]model.Record, int64, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT collection, id, seq, deleted, data FROM records WHERE seq > ? ORDER BY seq`, seq)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	records := []model.Record{}
	for rows.Next() {
		var r model.Record
		var data string
		if err := rows.Scan(&r.Collection, &r.ID, &r.Seq, &r.Deleted, &data); err != nil {
			return nil, 0, err
		}
		if !r.Deleted {
			r.Data = json.RawMessage(data)
		}
		records = append(records, r)
		seq = r.Seq
	}
	return records, seq, rows.Err()
}

// All returns every record that is not deleted, in the order they were written.
func (s *Store) All(ctx context.Context) ([]model.Record, error) {
	records, _, err := s.Since(ctx, 0)
	return slices.DeleteFunc(records, func(r model.Record) bool { return r.Deleted }), err
}

// List returns the records of one collection.
func List[T any](ctx context.Context, s *Store, c model.Collection) ([]model.Item[T], error) {
	return list[T](ctx, s.db, c)
}

// querier is the database, or a transaction in it.
type querier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

func list[T any](ctx context.Context, q querier, c model.Collection) ([]model.Item[T], error) {
	rows, err := q.QueryContext(ctx, `SELECT id, data FROM records WHERE collection = ? AND deleted = 0 ORDER BY seq`, c)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []model.Item[T]
	for rows.Next() {
		var it model.Item[T]
		var data string
		if err := rows.Scan(&it.ID, &data); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(data), &it.Data); err != nil {
			return nil, fmt.Errorf("read %s %s: %w", c, it.ID, err)
		}
		items = append(items, it)
	}
	return items, rows.Err()
}

// Settings returns the settings, or the defaults before they were saved.
func (s *Store) Settings(ctx context.Context) (model.Settings, error) {
	items, err := List[model.Settings](ctx, s, model.SettingsColl)
	if err != nil || len(items) == 0 {
		return model.DefaultSettings(), err
	}
	return items[0].Data, nil
}

// Apply applies a change, all of it or nothing, and only once however often it
// is sent. It fails with a model.RefusedError when the change is not valid.
func (s *Store) Apply(ctx context.Context, c model.Change) error {
	if !model.ValidID(c.ID) {
		return model.Refuse("The change has an id that cannot be used.")
	}
	var gone []string
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		done, err := has(ctx, tx, `SELECT 1 FROM changes WHERE id = ?`, c.ID)
		if err != nil || done {
			return err
		}
		if gone, err = s.applyOps(ctx, tx, c.Ops); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO changes (id, applied_at) VALUES (?, ?)`, c.ID, now())
		return err
	})
	if err != nil {
		return err
	}
	s.RemovePhotos(gone)
	return nil
}

// Load writes the records of an export file, all of them or none. Records with
// the same id are replaced, and other records stay. old says that the file is from
// before there were properties.
func (s *Store) Load(ctx context.Context, records []model.Record, old bool) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		if old {
			var err error
			if records, err = upgrade(ctx, tx, records); err != nil {
				return err
			}
		}
		if err := s.write(ctx, tx, records); err != nil {
			return err
		}
		return s.dropUnusedProperty(ctx, tx, records)
	})
}

// write puts records in an order in which each finds the ones it points at.
func (s *Store) write(ctx context.Context, tx *sql.Tx, records []model.Record) error {
	ops := make([]model.Op, 0, len(records))
	for _, c := range model.LoadOrder {
		for _, r := range records {
			if r.Collection == c {
				ops = append(ops, model.Op{Collection: c, ID: r.ID, Data: r.Data})
			}
		}
	}
	if len(ops) != len(records) {
		return model.Refuse("The file holds a kind of record that this version does not know.")
	}
	_, err := s.applyOps(ctx, tx, ops)
	return err
}

// dropUnusedProperty removes the property that a new database starts with, when a
// file brought other ones and nobody has used it.
func (s *Store) dropUnusedProperty(ctx context.Context, tx *sql.Tx, loaded []model.Record) error {
	others := false
	for _, r := range loaded {
		if r.Collection == model.Properties {
			if r.ID == model.FirstProperty {
				return nil
			}
			others = true
		}
	}
	if !others {
		return nil
	}
	properties, err := list[model.Property](ctx, tx, model.Properties)
	if err != nil {
		return err
	}
	for _, p := range properties {
		if p.ID == model.FirstProperty && p.Data == model.NewProperty() {
			_, err = s.remove(ctx, tx, model.Op{Collection: model.Properties, ID: p.ID})
		}
	}
	var used *model.RefusedError
	if errors.As(err, &used) {
		return nil
	}
	return err
}

// applyOps returns the ids of the photos that were deleted.
func (s *Store) applyOps(ctx context.Context, tx *sql.Tx, ops []model.Op) ([]string, error) {
	var gone []string
	for _, op := range ops {
		if op.Delete {
			ids, err := s.remove(ctx, tx, op)
			if err != nil {
				return nil, err
			}
			gone = append(gone, ids...)
			continue
		}
		if err := s.put(ctx, tx, op); err != nil {
			return nil, err
		}
	}
	return gone, nil
}

func (s *Store) put(ctx context.Context, tx *sql.Tx, op model.Op) error {
	data, refs, err := model.Parse(op.Collection, op.ID, op.Data)
	if err != nil {
		return err
	}
	for _, r := range refs {
		ok, err := has(ctx, tx, `SELECT 1 FROM records WHERE collection = ? AND id = ? AND deleted = 0`, r.Collection, r.ID)
		if err != nil {
			return err
		}
		if !ok {
			return model.Refuse("It belongs to something in %s that is not there any more.", r.Collection)
		}
	}
	switch op.Collection {
	case model.Trees:
		if data, err = claimTreeID(ctx, tx, op.ID, data); err != nil {
			return err
		}
	case model.Photos:
		if _, err := os.Stat(s.PhotoPath(op.ID)); err != nil {
			return model.Refuse("The picture of a photo is missing.")
		}
	}
	return save(ctx, tx, op.Collection, op.ID, data, false)
}

// claimTreeID refuses an ID that another tree has or ever had in the same
// property, and keeps the ID a tree had before it was corrected or moved.
func claimTreeID(ctx context.Context, tx *sql.Tx, id string, data json.RawMessage) (json.RawMessage, error) {
	var t model.Tree
	if err := json.Unmarshal(data, &t); err != nil {
		return nil, err
	}
	trees, err := list[model.Tree](ctx, tx, model.Trees)
	if err != nil {
		return nil, err
	}
	wanted := model.Former{Property: t.Property, TreeID: t.TreeID}
	had := t.Former
	for _, other := range trees {
		if other.Data.Property == "" { // it waits for its own upgrade
			continue
		}
		if other.ID == id {
			had = append(had, other.Data.IDs()...)
		} else if slices.ContainsFunc(other.Data.IDs(), wanted.Same) {
			return nil, model.Refuse("%s is already used in this property, and an ID is never used twice. Choose another one.", t.TreeID)
		}
	}
	t.Former = nil
	for _, f := range had {
		if !f.Same(wanted) && !slices.ContainsFunc(t.Former, f.Same) {
			t.Former = append(t.Former, f)
		}
	}
	return json.Marshal(t)
}

// children lists the records that go when the record they belong to goes.
var children = map[model.Collection][]struct {
	collection model.Collection
	field      string
}{
	model.Entries:    {{model.Photos, "$.entry"}},
	model.Purchases:  {{model.Photos, "$.purchase"}},
	model.Materials:  {{model.Counts, "$.material"}, {model.Postponements, "$.material"}},
	model.Properties: {{model.Counts, "$.property"}},
}

func (s *Store) remove(ctx context.Context, tx *sql.Tx, op model.Op) ([]string, error) {
	switch op.Collection {
	case model.Trees:
		return nil, model.Refuse("A tree cannot be deleted. Correct it, or mark it dead.")
	case model.SettingsColl:
		return nil, model.Refuse("The settings cannot be deleted.")
	case model.Properties:
		used, err := has(ctx, tx, `SELECT 1 FROM records WHERE deleted = 0 AND collection IN ('trees', 'entries', 'jobs', 'purchases') AND ? IN (json_extract(data, '$.property'), json_extract(data, '$.keptAt'))`, op.ID)
		if err != nil {
			return nil, err
		}
		if used {
			return nil, model.Refuse("Something still belongs to this property, so it cannot be deleted.")
		}
		others, err := has(ctx, tx, `SELECT 1 FROM records WHERE deleted = 0 AND collection = ? AND id <> ?`, model.Properties, op.ID)
		if err != nil {
			return nil, err
		}
		if !others {
			return nil, model.Refuse("This is the only property, so it cannot be deleted.")
		}
	case model.Materials:
		used, err := has(ctx, tx, `SELECT 1 FROM records WHERE deleted = 0 AND collection IN ('entries', 'purchases', 'plan') AND instr(data, ?) > 0`, `"`+op.ID+`"`)
		if err != nil {
			return nil, err
		}
		if used {
			return nil, model.Refuse("This material is used in the log, a purchase or the fertilizer plan, so it cannot be deleted.")
		}
	}
	ok, err := has(ctx, tx, `SELECT 1 FROM records WHERE collection = ? AND id = ? AND deleted = 0`, op.Collection, op.ID)
	if err != nil || !ok {
		return nil, err
	}
	if err := save(ctx, tx, op.Collection, op.ID, json.RawMessage("null"), true); err != nil {
		return nil, err
	}
	var gone []string
	if op.Collection == model.Photos {
		gone = append(gone, op.ID)
	}
	for _, c := range children[op.Collection] {
		ids, err := column(ctx, tx, `SELECT id FROM records WHERE collection = ? AND deleted = 0 AND json_extract(data, ?) = ?`, c.collection, c.field, op.ID)
		if err != nil {
			return nil, err
		}
		for _, id := range ids {
			if err := save(ctx, tx, c.collection, id, json.RawMessage("null"), true); err != nil {
				return nil, err
			}
			if c.collection == model.Photos {
				gone = append(gone, id)
			}
		}
	}
	return gone, nil
}

func save(ctx context.Context, tx *sql.Tx, c model.Collection, id string, data json.RawMessage, deleted bool) error {
	_, err := tx.ExecContext(ctx, `
		INSERT INTO records (collection, id, seq, deleted, data)
		VALUES (?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records), ?, ?)
		ON CONFLICT (collection, id) DO UPDATE SET seq = excluded.seq, deleted = excluded.deleted, data = excluded.data`,
		c, id, deleted, string(data))
	return err
}

// PhotoPath returns where the picture of a photo is. The id must be valid.
func (s *Store) PhotoPath(id string) string { return filepath.Join(s.photos, id) }

// SavePhoto stores a picture and reports whether it is new. An id that is stored
// already is left as it is. It fails with a model.RefusedError when the file is
// not a picture.
func (s *Store) SavePhoto(id string, r io.Reader) (bool, error) {
	if !model.ValidID(id) {
		return false, model.Refuse("The photo has an id that cannot be used.")
	}
	if _, err := os.Stat(s.PhotoPath(id)); err == nil {
		return false, nil
	}
	in := bufio.NewReaderSize(r, 512)
	head, err := in.Peek(512)
	if err != nil && !errors.Is(err, io.EOF) {
		return false, err
	}
	if t := http.DetectContentType(head); !slices.Contains(pictureTypes, t) {
		return false, model.Refuse("The photo is not a JPEG, PNG or WebP picture.")
	}
	f, err := os.CreateTemp(s.photos, ".new-*")
	if err != nil {
		return false, err
	}
	defer os.Remove(f.Name())
	_, err = io.Copy(f, in)
	if err = errors.Join(err, f.Sync(), f.Close()); err != nil {
		return false, err
	}
	return true, os.Rename(f.Name(), s.PhotoPath(id))
}

var pictureTypes = []string{"image/jpeg", "image/png", "image/webp"}

// RemovePhotos deletes the pictures of photos whose records are gone.
func (s *Store) RemovePhotos(ids []string) {
	for _, id := range ids {
		if err := os.Remove(s.PhotoPath(id)); err != nil && !errors.Is(err, os.ErrNotExist) {
			slog.Error("a deleted photo's file stays behind", "photo", id, "err", err)
		}
	}
}

// inTx runs f in a transaction that is undone when f fails.
func (s *Store) inTx(ctx context.Context, f func(*sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // does nothing after Commit
	if err := f(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func has(ctx context.Context, tx *sql.Tx, query string, args ...any) (bool, error) {
	var one int
	err := tx.QueryRowContext(ctx, query, args...).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

func column(ctx context.Context, tx *sql.Tx, query string, args ...any) ([]string, error) {
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func now() string { return time.Now().UTC().Format(time.RFC3339) }
