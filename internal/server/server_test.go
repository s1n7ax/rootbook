package server

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"github.com/s1n7ax/rootbook/internal/forecast"
	"github.com/s1n7ax/rootbook/internal/model"
	"github.com/s1n7ax/rootbook/internal/reminder"
	"github.com/s1n7ax/rootbook/internal/store"
)

const password = "a made-up password"

// picture is the smallest thing that counts as a JPEG.
var picture = []byte("\xff\xd8\xff\xe0 a made-up picture")

func init() { passwordRounds = 1000 }

type rig struct {
	*testing.T
	dir    string
	store  *store.Store
	server *Server
	url    string
	client *http.Client
}

// start runs a server on a data folder, with a weather service and push service
// that the test may replace.
func start(t *testing.T, dir, pw string, push *http.Client) *rig {
	t.Helper()
	s, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	f := forecast.New("http://127.0.0.1:1/")
	r, err := reminder.New(t.Context(), s, f, push)
	if err != nil {
		t.Fatal(err)
	}
	app := fstest.MapFS{"index.html": {Data: []byte("<title>Rootbook</title>")}, "assets/a.js": {Data: []byte("1")}}
	srv, err := New(t.Context(), s, f, r, app, pw)
	if err != nil {
		t.Fatal(err)
	}
	h := httptest.NewServer(srv.Handler())
	t.Cleanup(h.Close)
	jar, _ := cookiejar.New(nil)
	return &rig{T: t, dir: dir, store: s, server: srv, url: h.URL, client: &http.Client{Jar: jar}}
}

func (r *rig) do(method, path string, body []byte) (int, []byte, http.Header) {
	r.Helper()
	req, _ := http.NewRequest(method, r.url+path, bytes.NewReader(body))
	res, err := r.client.Do(req)
	if err != nil {
		r.Fatal(err)
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(res.Body)
	return res.StatusCode, out, res.Header
}

func (r *rig) want(status int, method, path string, body []byte) []byte {
	r.Helper()
	got, out, _ := r.do(method, path, body)
	if got != status {
		r.Fatalf("%s %s: status %d (%s), want %d", method, path, got, out, status)
	}
	return out
}

func (r *rig) signIn() {
	r.Helper()
	r.want(http.StatusNoContent, "POST", "/api/login", []byte(`{"password":"`+password+`"}`))
}

type syncAnswer struct {
	Database string         `json:"database"`
	Results  []syncResult   `json:"results"`
	Records  []model.Record `json:"records"`
	Seq      int64          `json:"seq"`
}

func (r *rig) sync(since int64, changes ...model.Change) syncAnswer {
	r.Helper()
	body, _ := json.Marshal(map[string]any{"database": r.server.database, "since": since, "changes": changes})
	var a syncAnswer
	if err := json.Unmarshal(r.want(http.StatusOK, "POST", "/api/sync", body), &a); err != nil {
		r.Fatal(err)
	}
	return a
}

func put(change string, c model.Collection, id string, data any) model.Change {
	raw, _ := json.Marshal(data)
	return model.Change{ID: change, Ops: []model.Op{{Collection: c, ID: id, Data: raw}}}
}

func tree(id string) model.Tree {
	return model.Tree{Property: model.FirstProperty, TreeID: id, Kind: "Coconut", Status: "planted"}
}

func entry(trees ...string) model.Entry {
	return model.Entry{Date: "2026-09-08", Property: model.FirstProperty, Trees: trees, Action: "Other", CreatedAt: "2026-09-08T08:00:00Z"}
}

func remove(change string, c model.Collection, id string) model.Change {
	return model.Change{ID: change, Ops: []model.Op{{Collection: c, ID: id, Delete: true}}}
}

func (r *rig) mustSync(changes ...model.Change) syncAnswer {
	r.Helper()
	a := r.sync(0, changes...)
	for _, x := range a.Results {
		if x.Refused != "" {
			r.Fatalf("change %s was refused: %s", x.ID, x.Refused)
		}
	}
	return a
}

func (r *rig) refused(c model.Change, part string) {
	r.Helper()
	a := r.sync(0, c)
	if len(a.Results) != 1 || !strings.Contains(a.Results[0].Refused, part) {
		r.Fatalf("got %+v, want a refusal with %q", a.Results, part)
	}
}

func TestNothingWithoutSigningIn(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	for _, c := range [][2]string{
		{"POST", "/api/sync"}, {"GET", "/api/photos/x"}, {"PUT", "/api/photos/x"}, {"GET", "/api/export"},
		{"POST", "/api/import"}, {"GET", "/api/forecast"}, {"GET", "/api/push/key"}, {"POST", "/api/push/test"},
		{"PUT", "/api/push/subscription"}, {"DELETE", "/api/push/subscription"}, {"POST", "/api/logout"},
	} {
		r.want(http.StatusUnauthorized, c[0], c[1], []byte("{}"))
	}
}

func TestSessionSurvivesRestartAndEndsWithThePassword(t *testing.T) {
	dir := t.TempDir()
	r := start(t, dir, password, nil)
	_, _, header := r.do("POST", "/api/login", []byte(`{"password":"`+password+`"}`))
	cookie := header.Get("Set-Cookie")
	for _, part := range []string{"Max-Age=34560000", "HttpOnly", "SameSite=Strict"} {
		if !strings.Contains(cookie, part) {
			t.Errorf("cookie %q lacks %s", cookie, part)
		}
	}
	value := strings.Split(cookie, ";")[0]
	r.store.Close()

	try := func(pw string) int {
		again := start(t, dir, pw, nil)
		defer again.store.Close()
		req, _ := http.NewRequest("GET", again.url+"/api/push/key", nil)
		req.Header.Set("Cookie", value)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	if got := try(password); got != http.StatusOK {
		t.Errorf("after a restart: status %d, want 200", got)
	}
	if got := try("another password"); got != http.StatusUnauthorized {
		t.Errorf("after the password changed: status %d, want 401", got)
	}
}

func TestWrongPasswordsAreSlowedDown(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	now := time.Now()
	r.server.guard.now = func() time.Time { return now }
	wrong := []byte(`{"password":"guess"}`)
	for range freeTries {
		r.want(http.StatusUnauthorized, "POST", "/api/login", wrong)
	}
	right := []byte(`{"password":"` + password + `"}`)
	r.want(http.StatusTooManyRequests, "POST", "/api/login", right)
	now = now.Add(firstWait + time.Second)
	r.want(http.StatusUnauthorized, "POST", "/api/login", wrong)
	now = now.Add(firstWait + time.Second)
	r.want(http.StatusTooManyRequests, "POST", "/api/login", right)
	now = now.Add(firstWait)
	r.want(http.StatusNoContent, "POST", "/api/login", right)
}

// A guess that is still on its way when the wait begins must not be judged.
func TestGuessesSentTogetherAreSlowedDown(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	const guesses = 20
	var bodies []*io.PipeWriter
	statuses := make(chan int, guesses)
	for range guesses {
		in, out := io.Pipe()
		bodies = append(bodies, out)
		go func() {
			res, err := http.Post(r.url+"/api/login", "application/json", in)
			if err != nil {
				statuses <- 0
				return
			}
			res.Body.Close()
			statuses <- res.StatusCode
		}()
		if _, err := out.Write([]byte(`{"password":`)); err != nil {
			t.Fatal(err)
		}
	}
	for _, b := range bodies {
		_, _ = b.Write([]byte(`"a guess"}`))
		b.Close()
	}
	judged := 0
	for range guesses {
		if <-statuses == http.StatusUnauthorized {
			judged++
		}
	}
	if judged > freeTries {
		t.Errorf("%d guesses were judged, want at most %d", judged, freeTries)
	}
}

func TestAnotherSiteCannotUseTheSession(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	req, _ := http.NewRequest("POST", r.url+"/api/sync", strings.NewReader("{}"))
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	res, err := r.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusForbidden {
		t.Errorf("status %d, want 403", res.StatusCode)
	}
}

func TestTreeIDs(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	r.mustSync(put("c1", model.Trees, "a", tree("Coconut 1")))
	r.refused(put("c2", model.Trees, "b", tree(" coconut  1 ")), "coconut 1 is already used")
	// Correcting an ID keeps the old one taken, also for the server alone.
	r.mustSync(put("c3", model.Trees, "a", tree("Coconut 2")))
	r.refused(put("c4", model.Trees, "b", tree("Coconut 1")), "Coconut 1 is already used")
	r.mustSync(put("c5", model.Trees, "a", tree("Coconut 1")))
	r.refused(put("c6", model.Trees, "b", tree("Coconut 2")), "Coconut 2 is already used")
	r.refused(remove("c7", model.Trees, "a"), "cannot be deleted")
	// A refused change can be sent again after it was corrected.
	r.mustSync(put("c2", model.Trees, "b", tree("Coconut 3")))
}

func TestEachPropertyHasItsOwnTreeIDs(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	in := func(property, id string) model.Tree {
		x := tree(id)
		x.Property = property
		return x
	}
	r.refused(put("c0", model.Trees, "a", in("", "Coconut 1")), "in which property")
	r.refused(put("c0", model.Trees, "a", in("hill", "Coconut 1")), "not there any more")
	r.mustSync(
		put("c1", model.Properties, "hill", model.Property{Name: "Hill"}),
		put("c2", model.Trees, "a", tree("Coconut 1")),
		put("c3", model.Trees, "b", in("hill", "Coconut 1")),
	)
	// Moving a tree needs an ID that is free there, and leaves its old one taken.
	r.refused(put("c4", model.Trees, "a", in("hill", "Coconut 1")), "Coconut 1 is already used")
	r.mustSync(put("c5", model.Trees, "a", in("hill", "Coconut 2")))
	r.refused(put("c6", model.Trees, "c", tree("Coconut 1")), "Coconut 1 is already used")
	trees, err := store.List[model.Tree](t.Context(), r.store, model.Trees)
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range trees {
		if x.ID == "a" && (len(x.Data.Former) != 1 || x.Data.Former[0] != model.Former{Property: "first", TreeID: "Coconut 1"}) {
			t.Errorf("the moved tree's earlier IDs are %v", x.Data.Former)
		}
	}
}

func TestPropertyInUseStays(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	r.refused(remove("c1", model.Properties, model.FirstProperty), "the only property")
	bought := model.Purchase{Item: "Compost", Category: "Other", KeptAt: "hill", CreatedAt: "2026-09-08T08:00:00Z"}
	job := model.Job{Title: "Mend the fence", Action: "Other", Property: "hill"}
	r.mustSync(
		put("c2", model.Properties, "hill", model.Property{Name: "Hill"}),
		put("c3", model.Purchases, "p", bought),
		put("c4", model.Jobs, "j", job),
		put("c5", model.Materials, "m", model.Material{Name: "Compost", Unit: "g", Separate: true}),
		put("c6", model.Counts, "n", model.Count{Material: "m", Property: "hill", Date: "2026-09-08", CreatedAt: "2026-09-08T08:00:00Z"}),
	)
	r.refused(remove("c7", model.Properties, "hill"), "still belongs")
	r.mustSync(remove("c8", model.Purchases, "p"))
	r.refused(remove("c9", model.Properties, "hill"), "still belongs")
	r.mustSync(remove("c10", model.Jobs, "j"), remove("c11", model.Properties, "hill"))
	for _, x := range r.sync(0).Records {
		if x.Collection == model.Counts && !x.Deleted {
			t.Error("the count at the property stayed behind")
		}
	}
}

func TestChangesApplyOnceAndTogether(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	a := r.mustSync(put("c1", model.Trees, "a", tree("Coconut 1")), put("c2", model.Entries, "e", entry("a")))
	changed := entry("a")
	changed.Details = "corrected"
	r.mustSync(put("c3", model.Entries, "e", changed))
	r.mustSync(put("c2", model.Entries, "e", entry("a"))) // sent again after a lost answer
	b := r.sync(a.Seq)
	if len(b.Records) != 1 || !strings.Contains(string(b.Records[0].Data), "corrected") {
		t.Fatalf("got %+v, want only the corrected entry", b.Records)
	}
	half := put("c4", model.Trees, "b", tree("Coconut 2"))
	half.Ops = append(half.Ops, put("", model.Entries, "e2", entry("nobody")).Ops...)
	r.refused(half, "not there any more")
	if c := r.sync(b.Seq); len(c.Records) != 0 {
		t.Fatalf("half a change was applied: %+v", c.Records)
	}
	other := start(t, t.TempDir(), password, nil)
	other.signIn()
	if c := r.sync(b.Seq); c.Database == other.server.database {
		t.Error("two databases have the same id")
	}
}

func TestPhotosFollowTheirEntry(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	photo := model.Photo{Date: "2026-09-08", Entry: "e", CreatedAt: "2026-09-08T08:00:00Z"}
	r.mustSync(put("c1", model.Trees, "a", tree("Coconut 1")), put("c2", model.Entries, "e", entry("a")))
	r.refused(put("c3", model.Photos, "p", photo), "picture")
	r.want(http.StatusUnprocessableEntity, "PUT", "/api/photos/p", []byte("<script>"))
	r.want(http.StatusNoContent, "PUT", "/api/photos/p", picture)
	r.want(http.StatusNoContent, "PUT", "/api/photos/p", []byte("\xff\xd8\xff\xe0 sent twice"))
	r.mustSync(put("c3", model.Photos, "p", photo))
	if got := r.want(http.StatusOK, "GET", "/api/photos/p", nil); !bytes.Equal(got, picture) {
		t.Errorf("got %q", got)
	}
	r.want(http.StatusNotFound, "GET", "/api/photos/..%2Frootbook.db", nil)
	r.mustSync(model.Change{ID: "c4", Ops: []model.Op{{Collection: model.Entries, ID: "e", Delete: true}}})
	r.want(http.StatusNotFound, "GET", "/api/photos/p", nil)
	for _, rec := range r.sync(0).Records {
		if rec.Collection == model.Photos && !rec.Deleted {
			t.Error("the photo's record stayed behind")
		}
	}
}

// A phone sends a photo again when the first answer got lost. An answer that comes
// before the phone has sent everything looks like a broken connection to it.
func TestAnAnswerWaitsForTheWholePhoto(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.want(http.StatusUnauthorized, "PUT", "/api/photos/p", picture)
	r.signIn()
	r.want(http.StatusNoContent, "PUT", "/api/photos/p", picture)
	for id, status := range map[string]int{"p": http.StatusNoContent, "not-a-picture": http.StatusUnprocessableEntity} {
		in, out := io.Pipe()
		go func() {
			defer out.Close()
			for range 64 {
				if _, err := out.Write(make([]byte, 1<<16)); err != nil {
					t.Errorf("%s: the server stopped reading: %v", id, err)
					return
				}
			}
		}()
		req, _ := http.NewRequest("PUT", r.url+"/api/photos/"+id, in)
		res, err := r.client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != status {
			t.Errorf("%s: status %d, want %d", id, res.StatusCode, status)
		}
	}
}

func TestMaterialInUseStays(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	material := model.Material{Name: "Compost", Unit: "g", Fertilizer: true}
	used := entry("a")
	used.Action, used.Uses = model.ActionFertilizer, []model.Use{{Material: "m"}}
	r.mustSync(put("c1", model.Trees, "a", tree("Coconut 1")), put("c2", model.Materials, "m", material), put("c3", model.Entries, "e", used))
	r.refused(remove("c4", model.Materials, "m"), "cannot be deleted")
	r.mustSync(remove("c5", model.Entries, "e"), remove("c6", model.Materials, "m"))
}

func TestExportLoadsIntoAnEmptyApp(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	r.want(http.StatusNoContent, "PUT", "/api/photos/p", picture)
	r.mustSync(
		put("c1", model.Trees, "a", tree("Coconut 2")),
		put("c2", model.Trees, "a", tree("Coconut 1")),
		put("c3", model.Entries, "e", entry("a")),
		put("c4", model.Photos, "p", model.Photo{Date: "2026-09-08", Tree: "a", CreatedAt: "2026-09-08T08:00:00Z"}),
		put("c5", model.Contacts, "gone", model.Contact{Name: "Nobody"}),
		model.Change{ID: "c6", Ops: []model.Op{{Collection: model.Contacts, ID: "gone", Delete: true}}},
	)
	file := r.want(http.StatusOK, "GET", "/api/export", nil)

	empty := start(t, t.TempDir(), password, nil)
	empty.signIn()
	empty.want(http.StatusUnprocessableEntity, "POST", "/api/import", []byte("not an export"))
	for range 2 { // loading it twice changes nothing
		if got := string(empty.want(http.StatusOK, "POST", "/api/import", file)); !strings.Contains(got, `"records":4`) {
			t.Fatalf("got %s", got)
		}
	}
	plain := func(r *rig) map[string]string {
		m := map[string]string{}
		for _, x := range r.sync(0).Records {
			if !x.Deleted {
				m[string(x.Collection)+"/"+x.ID] = string(x.Data)
			}
		}
		return m
	}
	before, after := plain(r), plain(empty)
	if len(before) != 4 || len(after) != 4 {
		t.Fatalf("got %d and %d records, want 4", len(before), len(after))
	}
	for k, v := range before {
		if after[k] != v {
			t.Errorf("%s: got %s, want %s", k, after[k], v)
		}
	}
	if got := empty.want(http.StatusOK, "GET", "/api/photos/p", nil); !bytes.Equal(got, picture) {
		t.Errorf("the photo changed: %q", got)
	}

	// A file that clashes with what is there changes nothing at all.
	clash := start(t, t.TempDir(), password, nil)
	clash.signIn()
	a := clash.mustSync(put("c1", model.Trees, "other", tree("Coconut 1")))
	clash.want(http.StatusUnprocessableEntity, "POST", "/api/import", file)
	if got := clash.sync(a.Seq); len(got.Records) != 0 {
		t.Errorf("a refused file left %+v", got.Records)
	}
	clash.want(http.StatusNotFound, "GET", "/api/photos/p", nil)
}

func TestAFileFromBeforePropertiesLoads(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/upgrade-case.json")
	if err != nil {
		t.Fatal(err)
	}
	var c struct{ Before []model.Record }
	if err := json.Unmarshal(raw, &c); err != nil {
		t.Fatal(err)
	}
	file := func(version int) []byte {
		var out bytes.Buffer
		z := zip.NewWriter(&out)
		w, _ := z.Create("rootbook.json")
		_ = json.NewEncoder(w).Encode(map[string]any{"format": "rootbook", "version": version, "records": c.Before})
		z.Close()
		return out.Bytes()
	}
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	r.want(http.StatusUnprocessableEntity, "POST", "/api/import", file(3)) // from a newer version
	r.want(http.StatusOK, "POST", "/api/import", file(1))
	want := 0
	for _, x := range c.Before {
		if x.Collection == model.Trees {
			want++
		}
	}
	trees, err := store.List[model.Tree](t.Context(), r.store, model.Trees)
	if err != nil || len(trees) != want {
		t.Fatalf("got %d trees (%v), want %d", len(trees), err, want)
	}
	for _, x := range trees {
		if want := (model.Former{Property: "first", TreeID: "P01"}); x.ID == "t1" && (x.Data.TreeID != "Coconut 1" || x.Data.Former[0] != want) {
			t.Errorf("P01 became %+v", x.Data)
		}
	}
}

// A new app has a property of its own. It must not stay next to those of a file.
func TestAFileReplacesTheUnusedProperty(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	r.signIn()
	r.mustSync(put("c1", model.Properties, "hill", model.Property{Name: "Hill"}), remove("c2", model.Properties, model.FirstProperty))
	file := r.want(http.StatusOK, "GET", "/api/export", nil)
	names := func(r *rig) string {
		var all []string
		for _, x := range r.sync(0).Records {
			if x.Collection == model.Properties && !x.Deleted {
				all = append(all, x.ID)
			}
		}
		return strings.Join(all, " ")
	}
	empty := start(t, t.TempDir(), password, nil)
	empty.signIn()
	empty.want(http.StatusOK, "POST", "/api/import", file)
	if got := names(empty); got != "hill" {
		t.Errorf("an empty app has the properties %q, want only the file's", got)
	}
	used := start(t, t.TempDir(), password, nil)
	used.signIn()
	used.mustSync(put("c1", model.Trees, "a", tree("Coconut 1")))
	used.want(http.StatusOK, "POST", "/api/import", file)
	if got := names(used); got != "first hill" {
		t.Errorf("an app with a tree has the properties %q, want its own too", got)
	}
}

func TestReminderReachesASubscribedDevice(t *testing.T) {
	var sent atomic.Int32
	status := http.StatusServiceUnavailable
	push := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Content-Encoding") != "aes128gcm" || !strings.HasPrefix(r.Header.Get("Authorization"), "vapid ") {
			t.Errorf("unexpected push request: %v", r.Header)
		}
		sent.Add(1)
		w.WriteHeader(status)
	}))
	defer push.Close()
	r := start(t, t.TempDir(), password, push.Client())
	r.signIn()
	r.want(http.StatusConflict, "POST", "/api/push/test", nil)

	key, _ := ecdh.P256().GenerateKey(rand.Reader)
	b64 := base64.RawURLEncoding.EncodeToString
	sub := []byte(`{"endpoint":"` + push.URL + `/device","keys":{"p256dh":"` + b64(key.PublicKey().Bytes()) + `","auth":"` + b64(make([]byte, 16)) + `"}}`)
	r.want(http.StatusNoContent, "PUT", "/api/push/subscription", sub)
	job := model.Job{Title: "Water", Action: "Watering", Date: "2027-01-10"}
	r.mustSync(put("c1", model.Jobs, "j", job))

	tick := func(at string, want int32) {
		t.Helper()
		now, err := time.Parse(time.RFC3339, at)
		if err != nil {
			t.Fatal(err)
		}
		sent.Store(0)
		if err := r.server.reminder.Tick(context.Background(), now); err != nil {
			t.Fatal(err)
		}
		if got := sent.Load(); got != want {
			t.Errorf("at %s: %d messages, want %d", at, got, want)
		}
	}
	tick("2027-01-09T07:00:00+05:30", 0) // the day before
	tick("2027-01-10T06:59:59+05:30", 0) // too early
	tick("2027-01-10T07:00:00+05:30", 1) // the push service fails
	tick("2027-01-10T07:01:00+05:30", 0) // it is left alone for a while
	status = http.StatusCreated
	tick("2027-01-10T07:05:01+05:30", 1)
	tick("2027-01-10T18:00:00+05:30", 0) // once a day
	tick("2027-01-11T09:00:00+05:30", 1) // each later day, also after a late start
	r.want(http.StatusNoContent, "POST", "/api/push/test", nil)
	done := entry()
	done.Job, done.Date = "j", "2027-01-11"
	r.mustSync(put("c2", model.Entries, "e", done))
	tick("2027-01-12T07:00:00+05:30", 0) // it was done

	r.mustSync(put("c3", model.Jobs, "k", job))
	status = http.StatusGone
	tick("2027-01-13T07:00:00+05:30", 1)
	r.want(http.StatusConflict, "POST", "/api/push/test", nil) // the device was forgotten
}

func TestWebApp(t *testing.T) {
	r := start(t, t.TempDir(), password, nil)
	for path, cache := range map[string]string{"/": "no-cache", "/trees/a": "no-cache", "/assets/a.js": "immutable"} {
		status, _, h := r.do("GET", path, nil)
		if status != http.StatusOK || !strings.Contains(h.Get("Cache-Control"), cache) {
			t.Errorf("%s: status %d, cache %q", path, status, h.Get("Cache-Control"))
		}
	}
	r.want(http.StatusNotFound, "GET", "/assets/old.js", nil)
}
