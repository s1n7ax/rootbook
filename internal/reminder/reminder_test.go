package reminder

import (
	"strings"
	"testing"

	"github.com/s1n7ax/rootbook/internal/due"
	"github.com/s1n7ax/rootbook/internal/forecast"
	"github.com/s1n7ax/rootbook/internal/model"
)

func TestCompose(t *testing.T) {
	g := due.Garden{
		Trees:     []model.Item[model.Tree]{{ID: "a", Data: model.Tree{TreeID: "T01"}}, {ID: "b", Data: model.Tree{TreeID: "T02"}}},
		Materials: []model.Item[model.Material]{{ID: "m", Data: model.Material{Name: "Palm mix", Unit: "g"}}},
	}
	fertilizer := due.Job{Title: "Palm mix", Date: "2026-12-31", Trees: []string{"a", "b"}, Fertilizer: true, Material: "m", Amount: 1500}
	water := due.Job{Title: "Water", Date: "2026-12-22", Trees: []string{"a"}}
	rain := forecast.Forecast{Days: []due.Rain{{Date: "2026-12-26", Mm: 12.4}, {Date: "2026-12-27", Mm: 1}}}
	for name, c := range map[string]struct {
		jobs     []due.Job
		forecast forecast.Forecast
		title    string
		body     string
	}{
		"rainy days are named": {[]due.Job{water, fertilizer}, rain, "2 jobs to do",
			"Water: 2 days late (T01)\nPalm mix, 1.5 kg per tree: in 7 days, Thu 31 Dec (T01, T02)\nRain expected: Sat 26 Dec (12 mm).\nApply on wet soil, never on dry soil."},
		"a missing forecast is said": {[]due.Job{fertilizer}, forecast.Forecast{}, "1 job to do",
			"Palm mix, 1.5 kg per tree: in 7 days, Thu 31 Dec (T01, T02)\nThe rain forecast is missing.\nApply on wet soil, never on dry soil."},
		"other jobs do not mention rain": {[]due.Job{water}, rain, "1 job to do", "Water: 2 days late (T01)"},
	} {
		t.Run(name, func(t *testing.T) {
			m := Compose(g, c.jobs, c.forecast, 5, "2026-12-24")
			if m.Title != c.title || m.Body != c.body {
				t.Errorf("got %q\n%s\nwant %q\n%s", m.Title, m.Body, c.title, c.body)
			}
		})
	}
}

// A push message holds about 4,000 bytes, so a long list must be cut.
func TestComposeStaysShort(t *testing.T) {
	var jobs []due.Job
	for range 50 {
		jobs = append(jobs, due.Job{Title: strings.Repeat("ප", 500), Date: "2026-12-24"})
	}
	m := Compose(due.Garden{}, jobs, forecast.Forecast{}, 5, "2026-12-24")
	if len(m.Body) > 3000 || !strings.Contains(m.Body, "and 44 more") {
		t.Errorf("%d bytes: %s", len(m.Body), m.Body)
	}
}
