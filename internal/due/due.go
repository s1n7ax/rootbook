// Package due works out which jobs are due when. The web app has the same rules
// in web/src/lib/due.ts, and both run the cases in testdata/due-cases.json.
package due

import (
	"cmp"
	"slices"
	"strings"
	"time"

	"github.com/s1n7ax/rootbook/internal/model"
)

const (
	// fertilizerNotice is how many days before its date a fertilizer job is announced.
	fertilizerNotice = 7
	// RainDays is how many coming days are searched for rain.
	RainDays = 10
)

// Garden is everything the due dates depend on.
type Garden struct {
	Trees         []model.Item[model.Tree]
	Entries       []model.Item[model.Entry]
	Jobs          []model.Item[model.Job]
	Plan          []model.Item[model.PlanRow]
	Postponements []model.Item[model.Postponement]
	Materials     []model.Item[model.Material]
}

// Job is a job that still has to be done, from the owner's own list or from the
// fertilizer plan. Date is empty when the job has none, and Property when it is
// for no property.
type Job struct {
	Key        string
	Title      string
	Date       string
	Property   string
	Trees      []string
	Fertilizer bool
	Material   string
	Amount     float64
}

// Jobs returns the open jobs on a day, the earliest first and those without a
// date last.
func Jobs(g Garden, today string) []Job {
	jobs := append(ownJobs(g), planJobs(g, today)...)
	slices.SortStableFunc(jobs, func(a, b Job) int {
		return cmp.Or(cmp.Compare(sortDate(a.Date), sortDate(b.Date)), strings.Compare(a.Title, b.Title), strings.Compare(a.Key, b.Key))
	})
	return jobs
}

func sortDate(d string) string {
	if d == "" {
		return "9999-99-99"
	}
	return d
}

func ownJobs(g Garden) []Job {
	dead := map[string]bool{}
	property := map[string]string{}
	for _, t := range g.Trees {
		dead[t.ID] = t.Data.Status == model.StatusDead
		property[t.ID] = t.Data.Property
	}
	lastDone := map[string]string{}
	for _, e := range g.Entries {
		if e.Data.Job != "" {
			lastDone[e.Data.Job] = max(lastDone[e.Data.Job], e.Data.Date)
		}
	}
	var jobs []Job
	for _, j := range g.Jobs {
		trees := slices.DeleteFunc(slices.Clone(j.Data.Trees), func(id string) bool { return dead[id] })
		if len(j.Data.Trees) > 0 && len(trees) == 0 {
			continue
		}
		date := j.Data.Date
		if last := lastDone[j.ID]; last != "" && last != j.Data.After {
			if j.Data.Every == nil {
				continue
			}
			date = Add(last, *j.Data.Every)
		}
		job := Job{
			Key: j.ID, Title: j.Data.Title, Date: date, Property: j.Data.Property, Trees: trees,
			Fertilizer: j.Data.Action == model.ActionFertilizer,
		}
		if len(trees) > 0 {
			job.Property = property[trees[0]]
		}
		jobs = append(jobs, job)
	}
	return jobs
}

func planJobs(g Garden, today string) []Job {
	names := map[string]string{}
	for _, m := range g.Materials {
		names[m.ID] = m.Data.Name
	}
	type treeMaterial struct{ tree, material string }
	lastGot := map[treeMaterial]string{}
	for _, e := range g.Entries {
		if e.Data.Action != model.ActionFertilizer {
			continue
		}
		for _, tree := range e.Data.Trees {
			for _, u := range e.Data.Uses {
				k := treeMaterial{tree, u.Material}
				lastGot[k] = max(lastGot[k], e.Data.Date)
			}
		}
	}
	postponed := map[treeMaterial]model.Postponement{}
	for _, p := range g.Postponements {
		postponed[treeMaterial{p.Data.Tree, p.Data.Material}] = p.Data
	}
	trees := slices.Clone(g.Trees)
	slices.SortFunc(trees, func(a, b model.Item[model.Tree]) int { return strings.Compare(a.Data.TreeID, b.Data.TreeID) })

	var jobs []Job
	index := map[string]int{}
	for _, t := range trees {
		if t.Data.Status == model.StatusDead || t.Data.PlantedDate == "" {
			continue
		}
		for _, material := range materialsFor(g.Plan, t.Data.Kind) {
			k := treeMaterial{t.ID, material}
			rows := planRows(g.Plan, t.Data.Kind, material)
			row, date := nextFertilizer(rows, t.Data.PlantedDate, lastGot[k], today)
			if row == nil {
				continue
			}
			if p, ok := postponed[k]; ok && p.After == lastGot[k] {
				date = p.Date
				if r := rowOn(rows, t.Data.PlantedDate, date); r != nil {
					row = r
				}
			}
			// Trees of one property that get the same amount on the same day are one job.
			key := row.ID + ":" + date + ":" + t.Data.Property
			if i, ok := index[key]; ok {
				jobs[i].Trees = append(jobs[i].Trees, t.ID)
				continue
			}
			index[key] = len(jobs)
			jobs = append(jobs, Job{
				Key: key, Title: names[material], Date: date, Property: t.Data.Property, Trees: []string{t.ID},
				Fertilizer: true, Material: material, Amount: row.Data.Amount,
			})
		}
	}
	return jobs
}

func sameKind(a, b string) bool { return strings.EqualFold(strings.TrimSpace(a), strings.TrimSpace(b)) }

func materialsFor(plan []model.Item[model.PlanRow], kind string) []string {
	var ids []string
	for _, r := range plan {
		if sameKind(r.Data.Kind, kind) && !slices.Contains(ids, r.Data.Material) {
			ids = append(ids, r.Data.Material)
		}
	}
	return ids
}

func planRows(plan []model.Item[model.PlanRow], kind, material string) []model.Item[model.PlanRow] {
	var rows []model.Item[model.PlanRow]
	for _, r := range plan {
		if sameKind(r.Data.Kind, kind) && r.Data.Material == material {
			rows = append(rows, r)
		}
	}
	slices.SortFunc(rows, func(a, b model.Item[model.PlanRow]) int {
		return cmp.Or(cmp.Compare(a.Data.FromMonths, b.Data.FromMonths), strings.Compare(a.ID, b.ID))
	})
	return rows
}

// nextFertilizer returns the plan row that is next for a tree, and its date: the
// last application plus the row's interval, and never before the row's starting
// age. A row is passed over once the tree has grown out of it.
func nextFertilizer(rows []model.Item[model.PlanRow], planted, last, today string) (*model.Item[model.PlanRow], string) {
	var best *model.Item[model.PlanRow]
	bestDate := ""
	for i := range rows {
		r := &rows[i]
		date := addMonths(planted, r.Data.FromMonths)
		if last != "" {
			date = max(date, Add(last, r.Data.Every))
		}
		if r.Data.UntilMonths != nil {
			if end := addMonths(planted, *r.Data.UntilMonths); date >= end || today >= end {
				continue
			}
		}
		if best == nil || date < bestDate {
			best, bestDate = r, date
		}
	}
	return best, bestDate
}

// rowOn returns the plan row for the tree's age on a date.
func rowOn(rows []model.Item[model.PlanRow], planted, date string) *model.Item[model.PlanRow] {
	for i := range rows {
		r := &rows[i]
		if date >= addMonths(planted, r.Data.FromMonths) && (r.Data.UntilMonths == nil || date < addMonths(planted, *r.Data.UntilMonths)) {
			return r
		}
	}
	return nil
}

// Announced reports whether a reminder on that day names the job. Every job is
// announced on its date and on each later day until it is done or postponed, and
// a fertilizer job also one week before.
func Announced(j Job, today string) bool {
	if j.Date == "" {
		return false
	}
	days := DaysBetween(today, j.Date)
	return days <= 0 || (j.Fertilizer && days == fertilizerNotice)
}

// NeedsRain reports whether the rain forecast matters for the job: it is a
// fertilizer job that is due within a week, or overdue.
func NeedsRain(j Job, today string) bool {
	return j.Fertilizer && j.Date != "" && DaysBetween(today, j.Date) <= fertilizerNotice
}

// Rain is the forecast rain of one day.
type Rain struct {
	Date string  `json:"date"`
	Mm   float64 `json:"mm"`
}

// RainyDays returns the coming days, today included, with at least mm of rain.
func RainyDays(forecast []Rain, today string, mm float64) []Rain {
	end := Add(today, model.Interval{N: RainDays, Unit: "day"})
	var days []Rain
	for _, r := range forecast {
		if r.Date >= today && r.Date < end && r.Mm >= mm {
			days = append(days, r)
		}
	}
	return days
}

// Add returns the date one interval later. A month later than the 31st is the
// last day of a shorter month.
func Add(date string, i model.Interval) string {
	switch i.Unit {
	case "month":
		return addMonths(date, i.N)
	case "week":
		return addDays(date, 7*i.N)
	default:
		return addDays(date, i.N)
	}
}

// DaysBetween returns how many days to is after from.
func DaysBetween(from, to string) int {
	return int(parse(to).Sub(parse(from)).Hours() / 24)
}

func addDays(date string, n int) string {
	return parse(date).AddDate(0, 0, n).Format(model.DateLayout)
}

func addMonths(date string, n int) string {
	d := parse(date)
	first := time.Date(d.Year(), d.Month()+time.Month(n), 1, 0, 0, 0, 0, time.UTC)
	last := first.AddDate(0, 1, -1).Day()
	return first.AddDate(0, 0, min(d.Day(), last)-1).Format(model.DateLayout)
}

// parse reads a date that was validated when its record was stored.
func parse(date string) time.Time {
	t, _ := time.Parse(model.DateLayout, date)
	return t
}
