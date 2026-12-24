package store

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/s1n7ax/rootbook/internal/model"
)

type upgradeCase struct{ Before, After []model.Record }

func loadCase(t *testing.T) upgradeCase {
	t.Helper()
	raw, err := os.ReadFile("../../testdata/upgrade-case.json")
	if err != nil {
		t.Fatal(err)
	}
	var c upgradeCase
	if err := json.Unmarshal(raw, &c); err != nil {
		t.Fatal(err)
	}
	return c
}

// check compares the records in a store with those of the case, whatever their
// order and that of their fields.
func (c upgradeCase) check(t *testing.T, s *Store) {
	t.Helper()
	plain := func(records []model.Record) map[string]any {
		m := map[string]any{}
		for _, r := range records {
			var data any
			if err := json.Unmarshal(r.Data, &data); err != nil {
				t.Fatal(err)
			}
			m[string(r.Collection)+"/"+r.ID] = data
		}
		return m
	}
	records, err := s.All(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	got, want := plain(records), plain(c.After)
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s:\n got %v\nwant %v", k, got[k], w)
		}
	}
	if len(got) != len(want) {
		t.Errorf("got %d records, want %d", len(got), len(want))
	}
}

func open(t *testing.T, dir string) *Store {
	t.Helper()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func TestOldDatabaseIsUpgradedOnce(t *testing.T) {
	c, dir := loadCase(t), t.TempDir()
	s := open(t, dir)
	for _, q := range []string{`DELETE FROM records`, `PRAGMA user_version = 0`} {
		if _, err := s.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	for i, r := range c.Before {
		if _, err := s.db.Exec(`INSERT INTO records (collection, id, seq, data) VALUES (?, ?, ?, ?)`, r.Collection, r.ID, i+1, string(r.Data)); err != nil {
			t.Fatal(err)
		}
	}
	s.Close()

	s = open(t, dir)
	c.check(t, s)
	// A device that had everything gets what changed.
	news, seq, err := s.Since(t.Context(), int64(len(c.Before)))
	if err != nil || len(news) != len(c.After)-1 {
		t.Errorf("a device gets %d records (%v), want all but the contact", len(news), err)
	}
	s.Close()
	if _, again, _ := open(t, dir).Since(t.Context(), 0); again != seq {
		t.Errorf("a restart changed the records: %d, then %d", seq, again)
	}
}

func TestOldFileIsUpgraded(t *testing.T) {
	c, s := loadCase(t), open(t, t.TempDir())
	for range 2 { // the second time, every tree keeps its ID
		if err := s.Load(t.Context(), c.Before, true); err != nil {
			t.Fatal(err)
		}
		c.check(t, s)
	}
}

// An old file must fit into an app that has trees of its own already.
func TestOldFileFindsFreeIDs(t *testing.T) {
	c, s := loadCase(t), open(t, t.TempDir())
	raw := json.RawMessage(`{"property":"first","treeId":"Coconut 1","kind":"Coconut","status":"planted"}`)
	if err := s.Load(t.Context(), []model.Record{{Collection: model.Trees, ID: "own", Data: raw}}, false); err != nil {
		t.Fatal(err)
	}
	if err := s.Load(t.Context(), c.Before, true); err != nil {
		t.Fatal(err)
	}
	trees, err := List[model.Tree](t.Context(), s, model.Trees)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, tree := range trees {
		got[tree.ID] = tree.Data.TreeID
	}
	want := map[string]string{
		"own": "Coconut 1", "t1": "Coconut 2", "t2": "Mango 1", "t3": "coconut 3", "t10": "Coconut 4",
		"t11": "King Coconut 1", "t12": "King Coconut 2",
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

// A broken upgrade must leave the old records as they are.
func TestFailedUpgradeChangesNothing(t *testing.T) {
	dir := t.TempDir()
	s := open(t, dir)
	for _, q := range []string{
		`DELETE FROM records`, `PRAGMA user_version = 0`,
		`INSERT INTO records (collection, id, seq, data) VALUES ('trees', 'a', 1, '{"treeId":"P01","kind":"Coconut","status":"planted"}'), ('entries', 'e', 2, '{"broken":true}')`,
	} {
		if _, err := s.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	s.Close()
	if s, err := Open(dir); err == nil {
		s.Close()
		t.Fatal("a database that cannot be upgraded was opened")
	}
	db, err := sql.Open("sqlite", "file:"+filepath.Join(dir, "rootbook.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var records, upgraded int
	err = db.QueryRow(`SELECT count(*), count(json_extract(data, '$.property')) FROM records`).Scan(&records, &upgraded)
	if err != nil || records != 2 || upgraded != 0 {
		t.Errorf("%d records, %d of them upgraded (%v), want 2 and none", records, upgraded, err)
	}
}
