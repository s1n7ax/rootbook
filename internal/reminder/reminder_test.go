package reminder

import (
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/s1n7ax/rootbook/internal/due"
	"github.com/s1n7ax/rootbook/internal/forecast"
	"github.com/s1n7ax/rootbook/internal/model"
)

func TestCompose(t *testing.T) {
	g := due.Garden{
		Trees:     []model.Item[model.Tree]{{ID: "a", Data: model.Tree{TreeID: "Coconut 2"}}, {ID: "b", Data: model.Tree{TreeID: "Coconut 10"}}},
		Materials: []model.Item[model.Material]{{ID: "m", Data: model.Material{Name: "Palm mix", Unit: "g"}}},
	}
	one := []model.Item[model.Property]{{ID: "home", Data: model.Property{Name: "Home"}}}
	three := append(one, model.Item[model.Property]{ID: "hill", Data: model.Property{Name: "Hill"}}, model.Item[model.Property]{ID: "far", Data: model.Property{Name: "Far"}})
	fertilizer := due.Job{Title: "Palm mix", Date: "2026-12-31", Property: "home", Trees: []string{"b", "a"}, Fertilizer: true, Material: "m", Amount: 1500}
	there := due.Job{Title: "Compost", Date: "2026-12-24", Property: "hill", Fertilizer: true}
	anywhere := due.Job{Title: "Compost", Date: "2026-12-24", Fertilizer: true}
	water := due.Job{Title: "Water", Date: "2026-12-22", Property: "home", Trees: []string{"a"}}
	rain := map[string]forecast.Forecast{
		"home": {Days: []due.Rain{{Date: "2026-12-26", Mm: 12.4}, {Date: "2026-12-27", Mm: 1}}},
		"hill": {Days: []due.Rain{{Date: "2026-12-26", Mm: 1}}},
	}
	for name, c := range map[string]struct {
		properties []model.Item[model.Property]
		jobs       []due.Job
		forecasts  map[string]forecast.Forecast
		title      string
		body       string
	}{
		"rainy days are named": {one, []due.Job{water, fertilizer}, rain, "2 jobs to do",
			"Water: 2 days late (Coconut 2)\nPalm mix, 1.5 kg per tree: in 7 days, Thu 31 Dec (Coconut 2, Coconut 10)\nRain expected: Sat 26 Dec (12 mm).\nApply on wet soil, never on dry soil."},
		"a missing forecast is said": {one, []due.Job{fertilizer}, nil, "1 job to do",
			"Palm mix, 1.5 kg per tree: in 7 days, Thu 31 Dec (Coconut 2, Coconut 10)\nThe rain forecast is missing.\nApply on wet soil, never on dry soil."},
		"other jobs do not mention rain": {one, []due.Job{water}, rain, "1 job to do", "Water: 2 days late (Coconut 2)"},
		"each property is named with its own rain": {three, []due.Job{water, there, fertilizer}, rain, "3 jobs to do",
			"Water: 2 days late (Home: Coconut 2)\nCompost: today (Hill)\nPalm mix, 1.5 kg per tree: in 7 days, Thu 31 Dec (Home: Coconut 2, Coconut 10)\n" +
				"Rain expected in Home: Sat 26 Dec (12 mm).\nNo rainy day in Hill in the next 10 days.\nApply on wet soil, never on dry soil."},
		"a job for no property has the rain of all": {three, []due.Job{anywhere}, rain, "1 job to do",
			"Compost: today\nRain expected in Home: Sat 26 Dec (12 mm).\nNo rainy day in Hill in the next 10 days.\n" +
				"The rain forecast for Far is missing.\nApply on wet soil, never on dry soil."},
	} {
		t.Run(name, func(t *testing.T) {
			m := Compose(g, c.properties, c.jobs, c.forecasts, 5, "2026-12-24")
			if m.Title != c.title || m.Body != c.body {
				t.Errorf("got %q\n%s\nwant %q\n%s", m.Title, m.Body, c.title, c.body)
			}
		})
	}
}

// A push message holds about 4,000 bytes, so a long list must be cut.
func TestComposeStaysShort(t *testing.T) {
	long := strings.Repeat("ප", 500)
	var jobs []due.Job
	for range 50 {
		jobs = append(jobs, due.Job{Title: long, Date: "2026-12-24"})
	}
	m := Compose(due.Garden{}, nil, jobs, nil, 5, "2026-12-24")
	if len(m.Body) > 3000 || !strings.Contains(m.Body, "and 44 more") {
		t.Errorf("%d bytes: %s", len(m.Body), m.Body)
	}
	var properties []model.Item[model.Property]
	for i := range jobs {
		id := string(rune('A' + i))
		properties = append(properties, model.Item[model.Property]{ID: id, Data: model.Property{Name: long}})
		jobs[i].Property, jobs[i].Fertilizer = id, true
	}
	m = Compose(due.Garden{}, properties, jobs, nil, 5, "2026-12-24")
	if len(m.Body) > 3010 || !utf8.ValidString(m.Body) {
		t.Errorf("%d bytes: %s", len(m.Body), m.Body)
	}
}
