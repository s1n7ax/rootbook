package model

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"
)

// RefusedError says why a change was not applied. Its text is shown to the owner.
type RefusedError struct{ Reason string }

func (e *RefusedError) Error() string { return e.Reason }

// Refuse makes a RefusedError.
func Refuse(format string, args ...any) error {
	return &RefusedError{Reason: fmt.Sprintf(format, args...)}
}

// DateLayout is how every date is written.
const DateLayout = "2006-01-02"

var (
	statuses  = []string{"in polybag", "planted", "growing", "sick", StatusDead}
	actions   = []string{"Bought", "Hole dug", "Planted", ActionFertilizer, "Watering", "Mulching", "Pest / disease", "Measured", "Other"}
	units     = []string{"g", "ml", "ft", "m", "piece", "lot"}
	intervals = []string{"day", "week", "month"}

	idPattern   = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9:_-]{0,99}$`)
	timePattern = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)
)

// Ref is a record that must exist for another record to be valid.
type Ref struct {
	Collection Collection
	ID         string
}

// ValidID reports whether id can name a record or a photo file.
func ValidID(id string) bool { return idPattern.MatchString(id) }

type validator interface {
	validate() error
	refs() []Ref
}

// Parse checks the data of a record and returns it in its canonical form with
// the records it points at. It fails with a RefusedError.
func Parse(c Collection, id string, data []byte) (json.RawMessage, []Ref, error) {
	if !ValidID(id) {
		return nil, nil, Refuse("The record has an id that cannot be used.")
	}
	var v validator
	switch c {
	case Properties:
		v = &Property{}
	case Trees:
		v = &Tree{}
	case Entries:
		v = &Entry{}
	case Jobs:
		v = &Job{}
	case Plan:
		v = &PlanRow{}
	case Postponements:
		v = &Postponement{}
	case Purchases:
		v = &Purchase{}
	case Materials:
		v = &Material{}
	case Counts:
		v = &Count{}
	case Contacts:
		v = &Contact{}
	case Photos:
		v = &Photo{}
	case SettingsColl:
		if id != SettingsID {
			return nil, nil, Refuse("There is only one settings record.")
		}
		v = &Settings{}
	default:
		return nil, nil, Refuse("There is no collection %q.", c)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return nil, nil, Refuse("The record cannot be read: %v.", err)
	}
	if err := v.validate(); err != nil {
		return nil, nil, err
	}
	out, err := json.Marshal(v)
	if err != nil {
		return nil, nil, Refuse("The record cannot be stored: %v.", err)
	}
	return out, v.refs(), nil
}

// check collects the first problem of a record.
type check struct{ err error }

func (c *check) that(ok bool, format string, args ...any) {
	if c.err == nil && !ok {
		c.err = Refuse(format, args...)
	}
}

func (c *check) text(name, s string, required bool) {
	c.that(!required || strings.TrimSpace(s) != "", "%s is missing.", name)
	c.that(len(s) <= 20000, "%s is too long.", name)
}

func (c *check) title(name, s string, required bool) {
	c.text(name, s, required)
	c.that(len(s) <= 600, "%s is too long.", name)
}

func (c *check) date(name, s string, required bool) {
	if s == "" {
		c.that(!required, "%s is missing.", name)
		return
	}
	_, err := time.Parse(DateLayout, s)
	c.that(err == nil, "%s is not a date.", name)
}

func (c *check) oneOf(name, s string, all []string) {
	c.that(slices.Contains(all, s), "%s cannot be %q.", name, s)
}

func (c *check) amount(name string, f *float64) {
	c.that(f == nil || (*f >= 0 && *f <= 1e12 && !math.IsNaN(*f)), "%s must be zero or more.", name)
}

func (c *check) stamp(s string) {
	_, err := time.Parse(time.RFC3339, s)
	c.that(err == nil, "The time the record was made is missing.")
}

func (c *check) every(i Interval) {
	c.oneOf("The repeat", i.Unit, intervals)
	c.that(i.N >= 1 && i.N <= 1000, "The repeat must be between 1 and 1000.")
}

func (p *Property) validate() error {
	var c check
	c.title("The name", p.Name, true)
	c.that((p.Latitude == nil) == (p.Longitude == nil), "The location needs both numbers.")
	c.that(p.Latitude == nil || math.Abs(*p.Latitude) <= 90, "The latitude must be between -90 and 90.")
	c.that(p.Longitude == nil || math.Abs(*p.Longitude) <= 180, "The longitude must be between -180 and 180.")
	return c.err
}

func (p *Property) refs() []Ref { return nil }

func (t *Tree) validate() error {
	var c check
	t.TreeID = strings.Join(strings.Fields(t.TreeID), " ")
	t.Kind = strings.TrimSpace(t.Kind)
	c.that(t.Property != "", "Say in which property the tree is.")
	c.title("The tree ID", t.TreeID, true)
	c.title("The kind", t.Kind, true)
	c.title("The type", t.Type, false)
	c.date("The bought date", t.BoughtDate, false)
	c.title("The source", t.Source, false)
	c.date("The planted date", t.PlantedDate, false)
	c.title("The place", t.Place, false)
	c.oneOf("The status", t.Status, statuses)
	c.text("The notes", t.Notes, false)
	return c.err
}

func (t *Tree) refs() []Ref { return []Ref{{Properties, t.Property}} }

func (e *Entry) validate() error {
	var c check
	e.Trees = noNil(e.Trees)
	c.date("The date", e.Date, true)
	c.that(len(e.Trees) > 0 || e.Job != "", "Choose at least one tree.")
	c.that(len(e.Trees) == 0 || e.Property != "", "Say in which property it was done.")
	c.oneOf("The action", e.Action, actions)
	c.text("The details", e.Details, false)
	c.text("How it was applied", e.How, false)
	for _, u := range e.Uses {
		c.that(u.Material != "", "Choose a material.")
		c.amount("The amount", u.PerTree)
	}
	c.that(e.Action != ActionFertilizer || len(e.Uses) > 0, "Choose which fertilizer it was.")
	for tree, m := range e.Measures {
		c.that(slices.Contains(e.Trees, tree), "A measurement is for a tree that is not in the entry.")
		c.amount("The height", m.HeightCm)
		c.that(m.Leaves == nil || *m.Leaves >= 0, "The number of leaves must be zero or more.")
	}
	c.stamp(e.CreatedAt)
	return c.err
}

func (e *Entry) refs() []Ref {
	r := append(treeRefs(e.Trees), propertyRefs(e.Property)...)
	for _, u := range e.Uses {
		r = append(r, Ref{Materials, u.Material})
	}
	return r
}

func (j *Job) validate() error {
	var c check
	j.Trees = noNil(j.Trees)
	c.title("The job", j.Title, true)
	c.oneOf("The action", j.Action, actions)
	c.date("The date", j.Date, false)
	c.date("The last done date", j.After, false)
	c.that(len(j.Trees) == 0 || j.Property == "", "A job for trees is where its trees are.")
	if j.Every != nil {
		c.every(*j.Every)
		c.that(j.Date != "", "A repeating job needs a first date.")
	}
	c.text("The note", j.Note, false)
	return c.err
}

func (j *Job) refs() []Ref { return append(treeRefs(j.Trees), propertyRefs(j.Property)...) }

func (p *PlanRow) validate() error {
	var c check
	p.Kind = strings.TrimSpace(p.Kind)
	c.title("The kind", p.Kind, true)
	c.that(p.Material != "", "Choose a fertilizer.")
	c.that(p.FromMonths >= 0 && p.FromMonths <= 2400, "The starting age must be zero months or more.")
	c.that(p.UntilMonths == nil || (*p.UntilMonths > p.FromMonths && *p.UntilMonths <= 2400), "The last age must be above the starting age.")
	c.every(p.Every)
	c.that(p.Amount > 0 && p.Amount <= 1e9, "The amount must be above zero.")
	return c.err
}

func (p *PlanRow) refs() []Ref { return []Ref{{Materials, p.Material}} }

func (p *Postponement) validate() error {
	var c check
	c.date("The date", p.Date, true)
	c.date("The last done date", p.After, false)
	return c.err
}

func (p *Postponement) refs() []Ref { return []Ref{{Trees, p.Tree}, {Materials, p.Material}} }

func (p *Purchase) validate() error {
	var c check
	p.Trees = noNil(p.Trees)
	c.date("The date", p.Date, false)
	c.title("The item", p.Item, true)
	c.text("The details", p.Details, false)
	c.amount("The quantity", p.Quantity)
	c.title("The unit", p.Unit, false)
	c.that(p.UnitPriceCents == nil || *p.UnitPriceCents >= 0, "The unit price must be zero or more.")
	c.that(p.TotalCents >= 0 && p.TotalCents <= 1e15, "The total must be zero or more.")
	c.title("The category", p.Category, true)
	c.title("The place", p.Place, false)
	c.title("The receipt number", p.Receipt, false)
	c.amount("The amount of the material", p.MaterialAmount)
	c.that(p.Material == "" || p.MaterialAmount != nil, "Say how much of the material it was.")
	c.stamp(p.CreatedAt)
	return c.err
}

func (p *Purchase) refs() []Ref {
	r := append(treeRefs(p.Trees), propertyRefs(p.Property, p.KeptAt)...)
	if p.Material != "" {
		r = append(r, Ref{Materials, p.Material})
	}
	return r
}

func (m *Material) validate() error {
	var c check
	c.title("The name", m.Name, true)
	c.oneOf("The unit", m.Unit, units)
	c.text("The note", m.Note, false)
	return c.err
}

func (m *Material) refs() []Ref { return nil }

func (n *Count) validate() error {
	var c check
	c.date("The date", n.Date, true)
	c.amount("The amount", n.Amount)
	c.stamp(n.CreatedAt)
	return c.err
}

func (n *Count) refs() []Ref { return append(propertyRefs(n.Property), Ref{Materials, n.Material}) }

func (n *Contact) validate() error {
	var c check
	c.title("The name", n.Name, true)
	c.title("The role", n.Role, false)
	c.title("The place", n.Place, false)
	c.title("The phone number", n.Phone, false)
	c.text("The note", n.Note, false)
	return c.err
}

func (n *Contact) refs() []Ref { return nil }

func (p *Photo) validate() error {
	var c check
	c.date("The date", p.Date, true)
	c.text("The note", p.Note, false)
	c.that(len(p.refs()) == 1, "A photo belongs to one tree, one entry or one purchase.")
	c.stamp(p.CreatedAt)
	return c.err
}

func (p *Photo) refs() []Ref {
	var r []Ref
	for _, o := range []Ref{{Trees, p.Tree}, {Entries, p.Entry}, {Purchases, p.Purchase}} {
		if o.ID != "" {
			r = append(r, o)
		}
	}
	return r
}

func (s *Settings) validate() error {
	var c check
	c.that(timePattern.MatchString(s.ReminderTime), "The reminder time is not a time.")
	_, err := time.LoadLocation(s.TimeZone)
	c.that(err == nil && s.TimeZone != "", "There is no time zone %q.", s.TimeZone)
	c.that(s.RainyMm > 0 && s.RainyMm <= 1000, "The rain for a rainy day must be above zero.")
	return c.err
}

func (s *Settings) refs() []Ref { return nil }

func treeRefs(ids []string) []Ref {
	r := make([]Ref, 0, len(ids))
	for _, id := range ids {
		r = append(r, Ref{Trees, id})
	}
	return r
}

// propertyRefs leaves out the empty ids, which stand for no property.
func propertyRefs(ids ...string) []Ref {
	var r []Ref
	for _, id := range ids {
		if id != "" {
			r = append(r, Ref{Properties, id})
		}
	}
	return r
}

// noNil keeps an empty list a list in JSON, so the web app never meets null.
func noNil(ids []string) []string {
	if ids == nil {
		return []string{}
	}
	return ids
}
