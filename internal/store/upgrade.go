package store

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/s1n7ax/rootbook/internal/model"
)

// version is what the database says about the shape of its records. In a database
// from before there were properties it is 0.
const version = 2

// migrate brings the records of an older version up to date, and gives a new
// database its first property.
func (s *Store) migrate(ctx context.Context) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var found int
		if err := tx.QueryRowContext(ctx, `PRAGMA user_version`).Scan(&found); err != nil {
			return err
		}
		if found >= version {
			return nil
		}
		var records []model.Record
		for _, c := range []model.Collection{model.Trees, model.Entries, model.Jobs, model.Purchases, model.SettingsColl} {
			items, err := list[json.RawMessage](ctx, tx, c)
			if err != nil {
				return err
			}
			for _, it := range items {
				records = append(records, model.Record{Collection: c, ID: it.ID, Data: it.Data})
			}
		}
		records, err := upgrade(ctx, tx, records)
		if err != nil {
			return err
		}
		if err := s.write(ctx, tx, records); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, fmt.Sprintf(`PRAGMA user_version = %d`, version))
		return err
	})
}

// upgrade turns records from before there were properties into today's. They go to
// the first property, which takes over the garden's location from the settings. A
// tree gets its kind and a number as its ID, and the one it had, such as P01,
// becomes a former one. What is in the database already stays in its property, and
// a tree keeps the ID it has there. The web app does the same with a device's copy
// in web/src/lib/upgrade.ts, and both run the case in testdata/upgrade-case.json.
func upgrade(ctx context.Context, tx *sql.Tx, records []model.Record) ([]model.Record, error) {
	ids, err := newTreeIDs(ctx, tx, records)
	if err != nil {
		return nil, err
	}
	first, known, err := firstProperty(ctx, tx)
	if err != nil {
		return nil, err
	}
	out := make([]model.Record, 0, len(records)+1)
	for _, r := range records {
		var data map[string]json.RawMessage
		if err := json.Unmarshal(r.Data, &data); err != nil || data == nil {
			return nil, model.Refuse("The file holds a record that cannot be read.")
		}
		set := func(key string, value any) {
			data[key], _ = json.Marshal(value) // only text and lists of text
		}
		switch r.Collection {
		case model.Trees:
			t := ids[r.ID]
			delete(data, "formerIds")
			set("property", t.Property)
			set("treeId", t.TreeID)
			set("former", t.Former)
		case model.Entries, model.Jobs, model.Purchases:
			property, err := propertyOf(ctx, tx, r)
			if err != nil {
				return nil, err
			}
			if r.Collection == model.Jobs && hasTrees(data) {
				property = ""
			}
			set("property", property)
		case model.SettingsColl:
			var place struct{ Latitude, Longitude *float64 }
			if err := json.Unmarshal(r.Data, &place); err != nil {
				return nil, model.Refuse("The file holds a record that cannot be read.")
			}
			if place.Latitude != nil && place.Longitude != nil {
				first.Latitude, first.Longitude, known = place.Latitude, place.Longitude, false
			}
			delete(data, "latitude")
			delete(data, "longitude")
		}
		raw, err := json.Marshal(data)
		if err != nil {
			return nil, err
		}
		out = append(out, model.Record{Collection: r.Collection, ID: r.ID, Data: raw})
	}
	if !known {
		raw, err := json.Marshal(first)
		if err != nil {
			return nil, err
		}
		out = append(out, model.Record{Collection: model.Properties, ID: model.FirstProperty, Data: raw})
	}
	return out, nil
}

// newTreeIDs gives each tree its property and its ID, in the order of the old IDs.
func newTreeIDs(ctx context.Context, tx *sql.Tx, records []model.Record) (map[string]model.Tree, error) {
	type oldTree struct {
		id        string
		TreeID    string   `json:"treeId"`
		FormerIDs []string `json:"formerIds"`
		Kind      string   `json:"kind"`
	}
	var old []oldTree
	for _, r := range records {
		if r.Collection == model.Trees {
			t := oldTree{id: r.ID}
			if err := json.Unmarshal(r.Data, &t); err != nil {
				return nil, model.Refuse("The file holds a tree that cannot be read.")
			}
			old = append(old, t)
		}
	}
	// P9 comes before P10, and P99 before P100.
	slices.SortFunc(old, func(a, b oldTree) int {
		return cmp.Or(len(a.TreeID)-len(b.TreeID), strings.Compare(a.TreeID, b.TreeID))
	})

	here, err := list[model.Tree](ctx, tx, model.Trees)
	if err != nil {
		return nil, err
	}
	ids := map[string]model.Tree{}
	var taken []model.Former
	for _, t := range here {
		if t.Data.Property != "" {
			ids[t.ID] = t.Data
			taken = append(taken, t.Data.IDs()...)
		}
	}
	for _, t := range old {
		if _, ok := ids[t.id]; ok {
			continue
		}
		is := model.Former{Property: model.FirstProperty}
		kind := strings.Join(strings.Fields(t.Kind), " ") // as in an ID, so that Same finds it
		for n := 1; ; n++ {
			is.TreeID = fmt.Sprintf("%s %d", kind, n)
			if !slices.ContainsFunc(taken, is.Same) {
				break
			}
		}
		taken = append(taken, is)
		had := make([]model.Former, 0, len(t.FormerIDs)+1)
		for _, id := range append(t.FormerIDs, t.TreeID) {
			had = append(had, model.Former{Property: model.FirstProperty, TreeID: id})
		}
		ids[t.id] = model.Tree{Property: is.Property, TreeID: is.TreeID, Former: had}
	}
	return ids, nil
}

// firstProperty returns the first property, and whether the database has it.
func firstProperty(ctx context.Context, tx *sql.Tx) (model.Property, bool, error) {
	properties, err := list[model.Property](ctx, tx, model.Properties)
	for _, p := range properties {
		if p.ID == model.FirstProperty {
			return p.Data, true, err
		}
	}
	return model.NewProperty(), false, err
}

// propertyOf returns where a record is in the database, or the first property.
func propertyOf(ctx context.Context, tx *sql.Tx, r model.Record) (string, error) {
	var property sql.NullString
	err := tx.QueryRowContext(ctx, `SELECT json_extract(data, '$.property') FROM records WHERE collection = ? AND id = ? AND deleted = 0`, r.Collection, r.ID).Scan(&property)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	if property.Valid {
		return property.String, nil
	}
	return model.FirstProperty, nil
}

func hasTrees(data map[string]json.RawMessage) bool {
	var trees []string
	return json.Unmarshal(data["trees"], &trees) == nil && len(trees) > 0
}
