// Package reminder tells the owner's devices once a day which jobs are due.
package reminder

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"

	"github.com/s1n7ax/rootbook/internal/due"
	"github.com/s1n7ax/rootbook/internal/forecast"
	"github.com/s1n7ax/rootbook/internal/model"
	"github.com/s1n7ax/rootbook/internal/store"
)

const (
	// contact is what push services may use to reach the maker of the app.
	contact   = "https://github.com/s1n7ax/rootbook"
	maxListed = 6 // jobs named in one notification; the due list has them all
	maxName   = 80
	maxBody   = 3000 // bytes; a push message holds about 4,000 with everything
	retryGap  = 5 * time.Minute
)

// PushError means that a push service did not take a message.
type PushError struct{ Status int }

func (e *PushError) Error() string {
	return fmt.Sprintf("the push service answered with status %d", e.Status)
}

// Gone reports whether the device is no longer subscribed.
func (e *PushError) Gone() bool {
	return e.Status == http.StatusNotFound || e.Status == http.StatusGone
}

// Message is what a notification shows.
type Message struct {
	Title string `json:"title"`
	Body  string `json:"body"`
}

// Reminder sends the notifications.
type Reminder struct {
	store    *store.Store
	forecast *forecast.Client
	client   *http.Client
	public   string
	private  string
	failed   map[string]time.Time // when a push service last failed, by endpoint
}

// New prepares the push keys, which are made at the first start.
func New(ctx context.Context, s *store.Store, f *forecast.Client, client *http.Client) (*Reminder, error) {
	r := &Reminder{store: s, forecast: f, client: client, failed: map[string]time.Time{}}
	keys, err := s.Meta(ctx, "push_keys")
	if err != nil {
		return nil, err
	}
	if keys == "" {
		private, public, err := webpush.GenerateVAPIDKeys()
		if err != nil {
			return nil, fmt.Errorf("make the push keys: %w", err)
		}
		keys = public + " " + private
		if err := s.SetMeta(ctx, "push_keys", keys); err != nil {
			return nil, err
		}
	}
	r.public, r.private, _ = strings.Cut(keys, " ")
	return r, nil
}

// PublicKey is what a browser needs to subscribe.
func (r *Reminder) PublicKey() string { return r.public }

// Run checks every half minute until ctx ends.
func (r *Reminder) Run(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		if err := r.Tick(ctx, time.Now()); err != nil && ctx.Err() == nil {
			slog.Error("the reminders cannot be sent", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// Today returns the date in the garden, and whether the reminder time has passed.
func Today(s model.Settings, now time.Time) (string, bool) {
	zone, err := time.LoadLocation(s.TimeZone)
	if err != nil { // the zone was checked when it was saved
		zone = time.UTC
	}
	local := now.In(zone)
	return local.Format(model.DateLayout), local.Format("15:04") >= s.ReminderTime
}

// Tick sends today's reminder to every device that has not had it yet, once the
// reminder time has passed. A device whose push service fails is tried again.
func (r *Reminder) Tick(ctx context.Context, now time.Time) error {
	settings, err := r.store.Settings(ctx)
	if err != nil {
		return err
	}
	today, passed := Today(settings, now)
	if !passed {
		return nil
	}
	subs, err := r.store.Subscriptions(ctx, "")
	if err != nil {
		return err
	}
	var waiting []store.Subscription
	for _, s := range subs {
		if s.RemindedOn != today && now.Sub(r.failed[s.Endpoint]) >= retryGap {
			waiting = append(waiting, s)
		}
	}
	if len(waiting) == 0 {
		return nil
	}
	message, err := r.compose(ctx, settings, today)
	if err != nil {
		return err
	}
	for _, s := range waiting {
		if message != nil {
			if err := r.Send(ctx, s, *message); err != nil {
				slog.Warn("a reminder was not sent", "err", err)
				r.failed[s.Endpoint] = now
				continue
			}
		}
		delete(r.failed, s.Endpoint)
		if err := r.store.MarkReminded(ctx, s.Endpoint, today); err != nil {
			return err
		}
	}
	return nil
}

// Send sends one message to one device, and forgets the device when it is no
// longer subscribed.
func (r *Reminder) Send(ctx context.Context, s store.Subscription, m Message) error {
	payload, err := json.Marshal(m)
	if err != nil {
		return err
	}
	res, err := webpush.SendNotificationWithContext(ctx, payload,
		&webpush.Subscription{Endpoint: s.Endpoint, Keys: webpush.Keys{Auth: s.Auth, P256dh: s.P256dh}},
		&webpush.Options{
			HTTPClient: r.client, Subscriber: contact, TTL: int((20 * time.Hour).Seconds()), Urgency: webpush.UrgencyHigh,
			VAPIDPublicKey: r.public, VAPIDPrivateKey: r.private,
		})
	if err != nil {
		return err
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1<<16))
	if res.StatusCode < 300 {
		return nil
	}
	pushErr := &PushError{res.StatusCode}
	if pushErr.Gone() {
		if err := r.store.DeleteSubscription(ctx, s.Endpoint); err != nil {
			return err
		}
	}
	return pushErr
}

// compose returns today's message, or nil when no job is announced today.
func (r *Reminder) compose(ctx context.Context, s model.Settings, today string) (*Message, error) {
	g, err := garden(ctx, r.store)
	if err != nil {
		return nil, err
	}
	var jobs []due.Job
	rain := false
	for _, j := range due.Jobs(g, today) {
		if due.Announced(j, today) {
			jobs = append(jobs, j)
			rain = rain || due.NeedsRain(j, today)
		}
	}
	if len(jobs) == 0 {
		return nil, nil
	}
	properties, err := store.List[model.Property](ctx, r.store, model.Properties)
	if err != nil {
		return nil, err
	}
	var forecasts map[string]forecast.Forecast
	if rain {
		forecasts = r.forecast.All(ctx, properties, s.TimeZone)
	}
	m := Compose(g, properties, jobs, forecasts, s.RainyMm, today)
	return &m, nil
}

func garden(ctx context.Context, s *store.Store) (g due.Garden, err error) {
	load := func(f func() error) {
		if err == nil {
			err = f()
		}
	}
	load(func() (e error) { g.Trees, e = store.List[model.Tree](ctx, s, model.Trees); return })
	load(func() (e error) { g.Entries, e = store.List[model.Entry](ctx, s, model.Entries); return })
	load(func() (e error) { g.Jobs, e = store.List[model.Job](ctx, s, model.Jobs); return })
	load(func() (e error) { g.Plan, e = store.List[model.PlanRow](ctx, s, model.Plan); return })
	load(func() (e error) {
		g.Postponements, e = store.List[model.Postponement](ctx, s, model.Postponements)
		return
	})
	load(func() (e error) { g.Materials, e = store.List[model.Material](ctx, s, model.Materials); return })
	return g, err
}

// Compose writes the notification for the jobs that are announced today. It names
// the properties when there are several.
func Compose(g due.Garden, properties []model.Item[model.Property], jobs []due.Job, forecasts map[string]forecast.Forecast, rainyMm float64, today string) Message {
	treeIDs := map[string]string{}
	for _, t := range g.Trees {
		treeIDs[t.ID] = t.Data.TreeID
	}
	units := map[string]string{}
	for _, m := range g.Materials {
		units[m.ID] = m.Data.Unit
	}
	names := map[string]string{}
	if len(properties) > 1 {
		for _, p := range properties {
			names[p.ID] = p.Data.Name
		}
	}
	title := "1 job to do"
	if len(jobs) > 1 {
		title = strconv.Itoa(len(jobs)) + " jobs to do"
	}
	var lines []string
	rain := map[string]bool{}
	for i, j := range jobs {
		if due.NeedsRain(j, today) {
			rain[j.Property] = true
		}
		if i >= maxListed {
			continue
		}
		line := shorten(j.Title)
		if j.Amount > 0 {
			line += ", " + Amount(j.Amount, units[j.Material]) + " per tree"
		}
		line += ": " + when(j.Date, today)
		if where := where(j, names[j.Property], treeIDs); where != "" {
			line += " (" + shorten(where) + ")"
		}
		lines = append(lines, line)
	}
	if n := len(jobs) - maxListed; n > 0 {
		lines = append(lines, fmt.Sprintf("and %d more", n))
	}
	for _, p := range properties {
		if rain[p.ID] || rain[""] { // a job for no property may be done in any of them
			lines = append(lines, rainLine(forecasts[p.ID], names[p.ID], rainyMm, today))
		}
	}
	if len(rain) > 0 {
		lines = append(lines, "Apply on wet soil, never on dry soil.")
	}
	return Message{Title: title, Body: cut(strings.Join(lines, "\n"))}
}

// where says which trees a job is for, and in which property when it has a name.
func where(j due.Job, property string, treeIDs map[string]string) string {
	ids := make([]string, len(j.Trees))
	for i, id := range j.Trees {
		ids[i] = treeIDs[id]
	}
	// "Coconut 2" comes before "Coconut 10".
	slices.SortFunc(ids, func(a, b string) int {
		kind := func(id string) string { return strings.TrimRight(id, "0123456789") }
		return cmp.Or(strings.Compare(kind(a), kind(b)), cmp.Compare(len(a), len(b)), strings.Compare(a, b))
	})
	trees := strings.Join(ids, ", ")
	if property != "" && trees != "" {
		return property + ": " + trees
	}
	return property + trees
}

func rainLine(f forecast.Forecast, property string, mm float64, today string) string {
	in, about := "", ""
	if property != "" {
		in, about = " in "+shorten(property), " for "+shorten(property)
	}
	if f.Days == nil {
		return "The rain forecast" + about + " is missing."
	}
	rainy := due.RainyDays(f.Days, today, mm)
	if len(rainy) == 0 {
		return fmt.Sprintf("No rainy day%s in the next %d days.", in, due.RainDays)
	}
	days := make([]string, len(rainy))
	for i, r := range rainy {
		days[i] = fmt.Sprintf("%s (%.0f mm)", shortDate(r.Date), r.Mm)
	}
	return "Rain expected" + in + ": " + strings.Join(days, ", ") + "."
}

func when(date, today string) string {
	switch n := due.DaysBetween(today, date); {
	case n > 0:
		return fmt.Sprintf("in %d days, %s", n, shortDate(date))
	case n == 0:
		return "today"
	case n == -1:
		return "1 day late"
	default:
		return fmt.Sprintf("%d days late", -n)
	}
}

func shortDate(date string) string {
	t, err := time.Parse(model.DateLayout, date)
	if err != nil {
		return date
	}
	return t.Format("Mon 2 Jan")
}

// Amount writes an amount of a material with its unit.
func Amount(n float64, unit string) string {
	switch {
	case unit == "g" && n >= 1000:
		n, unit = n/1000, "kg"
	case unit == "ml" && n >= 1000:
		n, unit = n/1000, "l"
	case unit == "piece" && n != 1:
		unit = "pieces"
	case unit == "lot" && n != 1:
		unit = "lots"
	}
	return strconv.FormatFloat(n, 'f', -1, 64) + " " + unit
}

func shorten(s string) string {
	r := []rune(s)
	if len(r) <= maxName {
		return s
	}
	return string(r[:maxName-1]) + "…"
}

// cut keeps a message short enough for a push service.
func cut(body string) string {
	if len(body) <= maxBody {
		return body
	}
	return strings.ToValidUTF8(body[:maxBody], "") + "…"
}
