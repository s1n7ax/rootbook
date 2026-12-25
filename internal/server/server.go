// Package server is Rootbook's HTTP side: the web app and the API it uses.
package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/s1n7ax/rootbook/internal/backup"
	"github.com/s1n7ax/rootbook/internal/forecast"
	"github.com/s1n7ax/rootbook/internal/model"
	"github.com/s1n7ax/rootbook/internal/reminder"
	"github.com/s1n7ax/rootbook/internal/store"
)

const (
	maxSync   = 8 << 20
	maxImport = 8 << 30
)

// Server answers the web app.
type Server struct {
	store    *store.Store
	forecast *forecast.Client
	reminder *reminder.Reminder
	app      fs.FS
	password string
	database string
	guard    guard
}

// New prepares the server. app holds the built web app.
func New(ctx context.Context, s *store.Store, f *forecast.Client, r *reminder.Reminder, app fs.FS, password string) (*Server, error) {
	if err := checkPassword(ctx, s, password); err != nil {
		return nil, err
	}
	database, err := s.DatabaseID(ctx)
	if err != nil {
		return nil, err
	}
	return &Server{store: s, forecast: f, reminder: r, app: app, password: password, database: database, guard: guard{now: time.Now}}, nil
}

// Handler returns every route. Only the web app itself, which holds no records,
// is open to a device that is not signed in.
func (s *Server) Handler() http.Handler {
	api := http.NewServeMux()
	api.HandleFunc("POST /api/login", s.login)
	api.HandleFunc("POST /api/logout", s.signedIn(s.logout))
	api.HandleFunc("POST /api/sync", s.signedIn(s.sync))
	api.HandleFunc("GET /api/photos/{id}", s.signedIn(s.photo))
	api.HandleFunc("PUT /api/photos/{id}", s.signedIn(s.savePhoto))
	api.HandleFunc("GET /api/forecast", s.signedIn(s.rain))
	api.HandleFunc("GET /api/push/key", s.signedIn(s.pushKey))
	api.HandleFunc("PUT /api/push/subscription", s.signedIn(s.subscribe))
	api.HandleFunc("DELETE /api/push/subscription", s.signedIn(s.unsubscribe))
	api.HandleFunc("POST /api/push/test", s.signedIn(s.testPush))
	api.HandleFunc("GET /api/export", s.signedIn(s.export))
	api.HandleFunc("POST /api/import", s.signedIn(s.load))
	api.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) { fail(w, http.StatusNotFound, "There is nothing here.") })

	mux := http.NewServeMux()
	mux.Handle("/api/", readAll(http.NewCrossOriginProtection().Handler(api)))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	mux.HandleFunc("/", s.webApp)
	return secure(mux)
}

// readAll reads what is left of a request before the answer is sent. A browser
// takes an answer that comes while it is still sending for a broken connection.
func readAll(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r)
		_, _ = io.CopyN(io.Discard, r.Body, store.MaxPhoto)
	})
}

func secure(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}

// webApp serves the built files, and the app's page for every other address, so
// a link into the app works.
func (s *Server) webApp(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/")
	info, err := fs.Stat(s.app, name)
	switch {
	case err != nil || info.IsDir():
		if strings.HasPrefix(name, "assets/") {
			http.NotFound(w, r)
			return
		}
		name = "index.html"
		fallthrough
	case !strings.HasPrefix(name, "assets/"):
		w.Header().Set("Cache-Control", "no-cache")
	default: // the name of a file in assets/ changes with its content
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	}
	if strings.HasSuffix(name, ".webmanifest") {
		w.Header().Set("Content-Type", "application/manifest+json")
	}
	if name == "index.html" {
		// http.ServeFileFS redirects this name to "/".
		page, err := fs.ReadFile(s.app, name)
		if err != nil {
			http.Error(w, "The web app was not built into this program.", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(page)
		return
	}
	http.ServeFileFS(w, r, s.app, name)
}

type syncResult struct {
	ID      string `json:"id"`
	Refused string `json:"refused,omitempty"`
}

// sync applies the changes a device sends, in order, and answers with every
// record that changed since the device last asked.
func (s *Server) sync(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Database string         `json:"database"`
		Since    int64          `json:"since"`
		Changes  []model.Change `json:"changes"`
	}
	if !readJSON(w, r, maxSync, &body) {
		return
	}
	results := make([]syncResult, 0, len(body.Changes))
	for _, c := range body.Changes {
		result := syncResult{ID: c.ID}
		if err := s.store.Apply(r.Context(), c); err != nil {
			var refused *model.RefusedError
			if !errors.As(err, &refused) {
				broken(w, err)
				return
			}
			slog.Info("a change was refused", "reason", refused.Reason)
			result.Refused = refused.Reason
		}
		results = append(results, result)
	}
	if body.Database != s.database {
		body.Since = 0
	}
	records, seq, err := s.store.Since(r.Context(), body.Since)
	if err != nil {
		broken(w, err)
		return
	}
	reply(w, map[string]any{"database": s.database, "results": results, "records": records, "seq": seq})
}

func (s *Server) photo(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !model.ValidID(id) {
		fail(w, http.StatusNotFound, "There is no such photo.")
		return
	}
	f, err := os.Open(s.store.PhotoPath(id))
	if err != nil {
		fail(w, http.StatusNotFound, "There is no such photo.")
		return
	}
	defer f.Close()
	http.ServeContent(w, r, "", time.Time{}, f)
}

func (s *Server) savePhoto(w http.ResponseWriter, r *http.Request) {
	if _, err := s.store.SavePhoto(r.PathValue("id"), http.MaxBytesReader(w, r.Body, store.MaxPhoto)); err != nil {
		failWith(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// rain answers with the forecast for each property that has one, by its id.
func (s *Server) rain(w http.ResponseWriter, r *http.Request) {
	settings, err := s.store.Settings(r.Context())
	if err != nil {
		broken(w, err)
		return
	}
	properties, err := store.List[model.Property](r.Context(), s.store, model.Properties)
	if err != nil {
		broken(w, err)
		return
	}
	reply(w, s.forecast.All(r.Context(), properties, settings.TimeZone))
}

func (s *Server) pushKey(w http.ResponseWriter, _ *http.Request) {
	reply(w, map[string]string{"key": s.reminder.PublicKey()})
}

type subscription struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

func (s *Server) subscribe(w http.ResponseWriter, r *http.Request) {
	var body subscription
	if !readJSON(w, r, 1<<14, &body) {
		return
	}
	if u, err := url.Parse(body.Endpoint); err != nil || u.Scheme != "https" || body.Keys.P256dh == "" || body.Keys.Auth == "" {
		fail(w, http.StatusBadRequest, "The browser's push subscription cannot be used.")
		return
	}
	settings, err := s.store.Settings(r.Context())
	if err != nil {
		broken(w, err)
		return
	}
	sub := store.Subscription{Endpoint: body.Endpoint, P256dh: body.Keys.P256dh, Auth: body.Keys.Auth, Session: store.HashToken(token(r))}
	// A device that is added in the afternoon gets its first reminder tomorrow.
	if today, passed := reminder.Today(settings, time.Now()); passed {
		sub.RemindedOn = today
	}
	if err := s.store.SaveSubscription(r.Context(), sub); err != nil {
		broken(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) unsubscribe(w http.ResponseWriter, r *http.Request) {
	var body subscription
	if !readJSON(w, r, 1<<14, &body) {
		return
	}
	if err := s.store.DeleteSubscription(r.Context(), body.Endpoint); err != nil {
		broken(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// testPush sends a notification to the device that asks for it.
func (s *Server) testPush(w http.ResponseWriter, r *http.Request) {
	subs, err := s.store.Subscriptions(r.Context(), store.HashToken(token(r)))
	if err != nil {
		broken(w, err)
		return
	}
	if len(subs) == 0 {
		fail(w, http.StatusConflict, "Notifications are off on this device. Turn them on first.")
		return
	}
	for _, sub := range subs {
		err = s.reminder.Send(r.Context(), sub, reminder.Message{Title: "Rootbook works", Body: "Reminders will look like this. Tap to see what is due."})
		if err != nil {
			slog.Warn("the test notification was not sent", "err", err)
		}
	}
	if err != nil {
		fail(w, http.StatusBadGateway, "The notification could not be sent: "+err.Error()+".")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) export(w http.ResponseWriter, r *http.Request) {
	name := "rootbook-" + time.Now().Format(model.DateLayout) + ".zip"
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	out := &countingWriter{w: w}
	if err := backup.Write(r.Context(), s.store, out); err != nil {
		if out.n == 0 {
			w.Header().Del("Content-Disposition")
			broken(w, err)
			return
		}
		slog.Error("an export was cut off", "err", err)
		panic(http.ErrAbortHandler) // so the browser sees a broken download, not a short file
	}
}

type countingWriter struct {
	w io.Writer
	n int64
}

func (c *countingWriter) Write(p []byte) (int, error) {
	n, err := c.w.Write(p)
	c.n += int64(n)
	return n, err
}

func (s *Server) load(w http.ResponseWriter, r *http.Request) {
	f, err := os.CreateTemp(s.store.PhotoPath(""), ".import-*")
	if err != nil {
		broken(w, err)
		return
	}
	defer os.Remove(f.Name())
	_, err = io.Copy(f, http.MaxBytesReader(w, r.Body, maxImport))
	if err = errors.Join(err, f.Close()); err != nil {
		failWith(w, err)
		return
	}
	n, err := backup.Load(r.Context(), s.store, f.Name())
	if err != nil {
		failWith(w, err)
		return
	}
	reply(w, map[string]int{"records": n})
}

func readJSON(w http.ResponseWriter, r *http.Request, limit int64, into any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(into); err != nil {
		var large *http.MaxBytesError
		if errors.As(err, &large) {
			failWith(w, err)
		} else {
			fail(w, http.StatusBadRequest, "The request cannot be read.")
		}
		return false
	}
	return true
}

func reply(w http.ResponseWriter, body any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(body); err != nil {
		slog.Warn("an answer was not sent", "err", err)
	}
}

func fail(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": message})
}

// failWith answers with the reason of a refusal, and hides any other error.
func failWith(w http.ResponseWriter, err error) {
	var refused *model.RefusedError
	var large *http.MaxBytesError
	switch {
	case errors.As(err, &refused):
		fail(w, http.StatusUnprocessableEntity, refused.Reason)
	case errors.As(err, &large):
		fail(w, http.StatusRequestEntityTooLarge, "The file is too large.")
	default:
		broken(w, err)
	}
}

func broken(w http.ResponseWriter, err error) {
	slog.Error("a request failed", "err", err)
	fail(w, http.StatusInternalServerError, "Something went wrong on the server. Its log says what.")
}
