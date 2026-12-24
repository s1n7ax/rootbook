package due

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"

	"github.com/s1n7ax/rootbook/internal/model"
)

type item[T any] []struct {
	ID   string `json:"id"`
	Data T      `json:"data"`
}

func (l item[T]) items() []model.Item[T] {
	out := make([]model.Item[T], len(l))
	for i, x := range l {
		out[i] = model.Item[T]{ID: x.ID, Data: x.Data}
	}
	return out
}

type cases struct {
	Cases []struct {
		Name   string `json:"name"`
		Today  string `json:"today"`
		Garden struct {
			Trees         item[model.Tree]         `json:"trees"`
			Entries       item[model.Entry]        `json:"entries"`
			Jobs          item[model.Job]          `json:"jobs"`
			Plan          item[model.PlanRow]      `json:"plan"`
			Postponements item[model.Postponement] `json:"postponements"`
			Materials     item[model.Material]     `json:"materials"`
		} `json:"garden"`
		Jobs []struct {
			Key, Title, Date, Property string
			Trees                      []string
			Fertilizer                 bool
			Material                   string
			Amount                     float64
		} `json:"jobs"`
	} `json:"cases"`
	Rain struct {
		Today    string   `json:"today"`
		Mm       float64  `json:"mm"`
		Forecast []Rain   `json:"forecast"`
		Rainy    []string `json:"rainy"`
	} `json:"rain"`
}

func load(t *testing.T) cases {
	t.Helper()
	raw, err := os.ReadFile("../../testdata/due-cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var c cases
	if err := json.Unmarshal(raw, &c); err != nil {
		t.Fatal(err)
	}
	return c
}

func TestSharedCases(t *testing.T) {
	for _, c := range load(t).Cases {
		t.Run(c.Name, func(t *testing.T) {
			g := Garden{
				Trees: c.Garden.Trees.items(), Entries: c.Garden.Entries.items(), Jobs: c.Garden.Jobs.items(),
				Plan: c.Garden.Plan.items(), Postponements: c.Garden.Postponements.items(), Materials: c.Garden.Materials.items(),
			}
			got := Jobs(g, c.Today)
			if len(got) != len(c.Jobs) {
				t.Fatalf("got %d jobs %+v, want %d", len(got), got, len(c.Jobs))
			}
			for i, w := range c.Jobs {
				want := Job{w.Key, w.Title, w.Date, w.Property, w.Trees, w.Fertilizer, w.Material, w.Amount}
				if len(got[i].Trees) == 0 {
					got[i].Trees = []string{}
				}
				if !reflect.DeepEqual(got[i], want) {
					t.Errorf("job %d:\n got %+v\nwant %+v", i, got[i], want)
				}
			}
		})
	}
}

func TestRainyDays(t *testing.T) {
	c := load(t).Rain
	var got []string
	for _, r := range RainyDays(c.Forecast, c.Today, c.Mm) {
		got = append(got, r.Date)
	}
	if !reflect.DeepEqual(got, c.Rainy) {
		t.Errorf("got %v, want %v", got, c.Rainy)
	}
}

func TestAnnounced(t *testing.T) {
	for _, c := range []struct {
		date       string
		fertilizer bool
		want       bool
	}{
		{"2027-01-01", true, false},
		{"2026-12-31", true, true}, // one week before
		{"2026-12-30", true, false},
		{"2026-12-24", true, true}, // on the day
		{"2026-12-23", true, true}, // each later day
		{"2026-11-01", true, true},
		{"2026-12-31", false, false},
		{"2026-12-24", false, true},
		{"2026-12-01", false, true},
		{"", true, false},
	} {
		if got := Announced(Job{Date: c.date, Fertilizer: c.fertilizer}, "2026-12-24"); got != c.want {
			t.Errorf("Announced(%q, fertilizer %v) = %v, want %v", c.date, c.fertilizer, got, c.want)
		}
	}
}
