package forecast

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/s1n7ax/rootbook/internal/model"
)

func TestOneForecast(t *testing.T) {
	asked, down := 0, false
	var query string
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked++
		query = r.URL.Query().Get("latitude") + "," + r.URL.Query().Get("longitude")
		if down {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		_, _ = w.Write([]byte(`{"daily":{"time":["2026-12-24","2026-12-25"],"precipitation_sum":[6.5,null]}}`))
	}))
	defer service.Close()
	c := New(service.URL)
	now := time.Now()
	c.now = func() time.Time { return now }

	home := model.NewProperty()
	if f := c.get(t.Context(), home, "UTC"); f.Days != nil || asked != 0 {
		t.Fatalf("without a location: %+v after %d requests", f, asked)
	}
	lat, lon := 1.23456, -2.98765
	home.Latitude, home.Longitude = &lat, &lon
	step := func(after time.Duration, isDown bool, wantDays, wantAsked int) {
		t.Helper()
		now, down = now.Add(after), isDown
		if f := c.get(t.Context(), home, "UTC"); len(f.Days) != wantDays || asked != wantAsked {
			t.Fatalf("got %d days after %d requests, want %d after %d", len(f.Days), asked, wantDays, wantAsked)
		}
	}
	step(0, false, 1, 1)
	if query != "1.23,-2.99" {
		t.Errorf("the service was asked for %s, not for the rounded place", query)
	}
	step(time.Hour, false, 1, 1)     // still fresh
	step(3*time.Hour, true, 1, 2)    // down, but the last answer is good enough
	step(time.Minute, true, 1, 2)    // not asked again at once
	step(24*time.Hour, true, 0, 3)   // too old now, so it is missing
	step(6*time.Minute, false, 1, 4) // back

	// Somebody who closes the app while the forecast loads changes nothing.
	now = now.Add(24 * time.Hour)
	gone, leave := context.WithCancel(t.Context())
	leave()
	if f := c.get(gone, home, "UTC"); len(f.Days) != 1 || asked != 5 {
		t.Errorf("got %d days after %d requests, want 1 after 5", len(f.Days), asked)
	}
}

func TestEachPropertyHasItsOwnForecast(t *testing.T) {
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("latitude") == "3.00" {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		_, _ = fmt.Fprintf(w, `{"daily":{"time":["2026-12-24"],"precipitation_sum":[%s]}}`, r.URL.Query().Get("latitude"))
	}))
	defer service.Close()
	at := func(id string, lat float64) model.Item[model.Property] {
		return model.Item[model.Property]{ID: id, Data: model.Property{Latitude: &lat, Longitude: &lat}}
	}
	properties := []model.Item[model.Property]{at("home", 1), at("hill", 2), at("far", 3), {ID: "nowhere"}}
	c := New(service.URL)
	for range 2 { // the second time from memory
		all := c.All(t.Context(), properties, "UTC")
		if len(all) != 2 || all["home"].Days[0].Mm != 1 || all["hill"].Days[0].Mm != 2 {
			t.Errorf("got %+v, want the rain of home and hill", all)
		}
	}
}
