// Package model describes the records Rootbook keeps. The web app has the same
// shapes in web/src/lib/model.ts; change both together.
package model

import "encoding/json"

// Collection names one kind of record.
type Collection string

// The collections, named as in the sync protocol and in an export file.
const (
	Trees         Collection = "trees"
	Entries       Collection = "entries"
	Jobs          Collection = "jobs"
	Plan          Collection = "plan"
	Postponements Collection = "postponements"
	Purchases     Collection = "purchases"
	Materials     Collection = "materials"
	Counts        Collection = "counts"
	Contacts      Collection = "contacts"
	Photos        Collection = "photos"
	SettingsColl  Collection = "settings"
)

// SettingsID is the id of the only record in the settings collection.
const SettingsID = "app"

// ActionFertilizer is the action that moves a tree's next fertilizer date.
const ActionFertilizer = "Fertilizer"

// StatusDead is the status that stops a tree's jobs.
const StatusDead = "dead"

// LoadOrder lists every collection so that a record comes after the records it
// points at.
var LoadOrder = []Collection{
	Trees, Materials, SettingsColl, Contacts, Jobs, Plan, Purchases, Entries, Counts, Postponements, Photos,
}

// Tree is one plant that is tracked on its own. TreeID is its short name, such
// as P01. FormerIDs holds names it had before a correction; they stay taken.
type Tree struct {
	TreeID      string   `json:"treeId"`
	FormerIDs   []string `json:"formerIds,omitempty"`
	Kind        string   `json:"kind"`
	Type        string   `json:"type"`
	BoughtDate  string   `json:"boughtDate"`
	Source      string   `json:"source"`
	PlantedDate string   `json:"plantedDate"`
	Place       string   `json:"place"`
	Status      string   `json:"status"`
	Notes       string   `json:"notes"`
}

// Use is an amount of a material that an entry used. PerTree is in the
// material's unit, and nil when it is not known.
type Use struct {
	Material string   `json:"material"`
	PerTree  *float64 `json:"perTree"`
}

// Measure is what was measured on one tree.
type Measure struct {
	HeightCm *float64 `json:"heightCm"`
	Leaves   *int     `json:"leaves"`
}

// Entry is one line of the event log. Trees holds tree record ids, and may only
// be empty when the entry finished a job that is for no tree.
type Entry struct {
	Date      string             `json:"date"`
	Trees     []string           `json:"trees"`
	Action    string             `json:"action"`
	Details   string             `json:"details"`
	Uses      []Use              `json:"uses,omitempty"`
	How       string             `json:"how,omitempty"`
	Measures  map[string]Measure `json:"measures,omitempty"`
	Job       string             `json:"job,omitempty"`
	CreatedAt string             `json:"createdAt"`
}

// Interval is how often something repeats.
type Interval struct {
	N    int    `json:"n"`
	Unit string `json:"unit"`
}

// Job is something that has to be done. Date is its next date and applies for as
// long as the job was last done on After ("" before the first time); once it is
// done again, the next date counts from that day.
type Job struct {
	Title  string    `json:"title"`
	Action string    `json:"action"`
	Trees  []string  `json:"trees"`
	Date   string    `json:"date"`
	After  string    `json:"after"`
	Every  *Interval `json:"every"`
	Note   string    `json:"note"`
}

// PlanRow says how much of a fertilizer a kind of tree gets, and how often,
// from FromMonths until just before UntilMonths after planting.
type PlanRow struct {
	Kind        string   `json:"kind"`
	Material    string   `json:"material"`
	FromMonths  int      `json:"fromMonths"`
	UntilMonths *int     `json:"untilMonths"`
	Every       Interval `json:"every"`
	Amount      float64  `json:"amount"`
}

// Postponement moves one tree's next date for one fertilizer. It applies for as
// long as the tree last got that fertilizer on After.
type Postponement struct {
	Tree     string `json:"tree"`
	Material string `json:"material"`
	Date     string `json:"date"`
	After    string `json:"after"`
}

// Purchase is something that was paid for. Amounts of money are in cents. Date
// is empty when it is not known.
type Purchase struct {
	Date           string   `json:"date"`
	Item           string   `json:"item"`
	Details        string   `json:"details"`
	Quantity       *float64 `json:"quantity"`
	Unit           string   `json:"unit"`
	UnitPriceCents *int64   `json:"unitPriceCents"`
	TotalCents     int64    `json:"totalCents"`
	Category       string   `json:"category"`
	Place          string   `json:"place"`
	Receipt        string   `json:"receipt"`
	Trees          []string `json:"trees"`
	Material       string   `json:"material"`
	MaterialAmount *float64 `json:"materialAmount"`
	CreatedAt      string   `json:"createdAt"`
}

// Material is bought in an amount and used up on the trees.
type Material struct {
	Name       string `json:"name"`
	Unit       string `json:"unit"`
	Fertilizer bool   `json:"fertilizer"`
	Note       string `json:"note"`
}

// Count is an amount the owner measured by hand, or nil for "not counted yet".
type Count struct {
	Material  string   `json:"material"`
	Date      string   `json:"date"`
	Amount    *float64 `json:"amount"`
	CreatedAt string   `json:"createdAt"`
}

// Contact is a person or an office to call.
type Contact struct {
	Name  string `json:"name"`
	Role  string `json:"role"`
	Place string `json:"place"`
	Phone string `json:"phone"`
	Note  string `json:"note"`
}

// Photo describes one picture of a tree, an entry or a purchase. The picture
// itself is a file with the record's id.
type Photo struct {
	Date      string `json:"date"`
	Note      string `json:"note"`
	Tree      string `json:"tree,omitempty"`
	Entry     string `json:"entry,omitempty"`
	Purchase  string `json:"purchase,omitempty"`
	CreatedAt string `json:"createdAt"`
}

// Settings holds what the owner can change about the app.
type Settings struct {
	ReminderTime string   `json:"reminderTime"`
	TimeZone     string   `json:"timeZone"`
	Latitude     *float64 `json:"latitude"`
	Longitude    *float64 `json:"longitude"`
	RainyMm      float64  `json:"rainyMm"`
}

// DefaultSettings apply until the owner saves the settings.
func DefaultSettings() Settings {
	return Settings{ReminderTime: "07:00", TimeZone: "Asia/Colombo", RainyMm: 5}
}

// Item is a record with its id.
type Item[T any] struct {
	ID   string
	Data T
}

// Record is a stored record as the sync protocol and an export file carry it.
type Record struct {
	Collection Collection      `json:"collection"`
	ID         string          `json:"id"`
	Seq        int64           `json:"seq,omitempty"`
	Deleted    bool            `json:"deleted,omitempty"`
	Data       json.RawMessage `json:"data,omitempty"`
}

// Op writes or deletes one record.
type Op struct {
	Collection Collection      `json:"collection"`
	ID         string          `json:"id"`
	Delete     bool            `json:"delete,omitempty"`
	Data       json.RawMessage `json:"data,omitempty"`
}

// Change is a set of operations that apply together or not at all. The device
// makes its id, so sending a change twice applies it once.
type Change struct {
	ID  string `json:"id"`
	Ops []Op   `json:"ops"`
}
