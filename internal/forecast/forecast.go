// Package forecast gets the daily rain at each property from Open-Meteo.
package forecast

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"sync"
	"time"

	"github.com/s1n7ax/rootbook/internal/due"
	"github.com/s1n7ax/rootbook/internal/model"
)

// OpenMeteo is the address of the weather service.
const OpenMeteo = "https://api.open-meteo.com/v1/forecast"

const (
	fresh    = 3 * time.Hour    // a forecast this young is not asked for again
	usable   = 24 * time.Hour   // an older forecast counts as missing
	retryGap = 5 * time.Minute  // how long to leave the service alone after a failure
	timeout  = 15 * time.Second // for one request
)

// StatusError means that the weather service answered with something else than
// a forecast.
type StatusError struct{ Status int }

func (e *StatusError) Error() string {
	return fmt.Sprintf("the weather service answered with status %d", e.Status)
}

// Forecast is the coming rain at one place. Days is nil when it is missing.
type Forecast struct {
	FetchedAt string     `json:"fetchedAt"`
	Days      []due.Rain `json:"days"`
}

type place struct{ lat, lon, zone string }

// answer is the last one for a place. Its lock is held while the service is asked.
type answer struct {
	mu      sync.Mutex
	last    Forecast
	at      time.Time
	failure time.Time
}

// Client asks the weather service, and remembers its last answer for each place.
type Client struct {
	url string
	now func() time.Time

	mu      sync.Mutex
	answers map[place]*answer
}

// New returns a client for the weather service at url.
func New(url string) *Client {
	return &Client{url: url, now: time.Now, answers: map[place]*answer{}}
}

// All returns the forecast for each property, by its id. A property without a
// location has none, and neither has one whose forecast cannot be loaded.
func (c *Client) All(ctx context.Context, properties []model.Item[model.Property], zone string) map[string]Forecast {
	// They are asked together, because each may take a while to fail.
	forecasts := make([]Forecast, len(properties))
	var wg sync.WaitGroup
	for i, p := range properties {
		wg.Go(func() { forecasts[i] = c.get(ctx, p.Data, zone) })
	}
	wg.Wait()
	all := map[string]Forecast{}
	for i, p := range properties {
		if forecasts[i].Days != nil {
			all[p.ID] = forecasts[i]
		}
	}
	return all
}

func (c *Client) get(ctx context.Context, property model.Property, zone string) Forecast {
	if property.Latitude == nil || property.Longitude == nil {
		return Forecast{}
	}
	p := place{round(*property.Latitude), round(*property.Longitude), zone}
	c.mu.Lock()
	a := c.answers[p]
	if a == nil {
		a = &answer{}
		c.answers[p] = a
	}
	c.mu.Unlock()

	a.mu.Lock()
	defer a.mu.Unlock()
	now := c.now()
	if now.Sub(a.at) >= fresh && now.Sub(a.failure) >= retryGap {
		// The answer is kept for everybody, so the one who asked may leave.
		days, err := c.fetch(context.WithoutCancel(ctx), p)
		if err != nil {
			slog.Warn("a rain forecast cannot be loaded", "err", err)
			a.failure = now
		} else {
			a.last, a.at = Forecast{FetchedAt: now.UTC().Format(time.RFC3339), Days: days}, now
		}
	}
	if now.Sub(a.at) >= usable {
		return Forecast{}
	}
	return a.last
}

// round keeps 2 decimals, about 1 km, so the exact place is never sent.
func round(f float64) string {
	return strconv.FormatFloat(math.Round(f*100)/100, 'f', 2, 64)
}

func (c *Client) fetch(ctx context.Context, p place) ([]due.Rain, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	q := url.Values{
		"latitude": {p.lat}, "longitude": {p.lon}, "timezone": {p.zone},
		"daily": {"precipitation_sum"}, "forecast_days": {strconv.Itoa(due.RainDays + 1)},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.url+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, &StatusError{res.StatusCode}
	}
	var body struct {
		Daily struct {
			Time []string   `json:"time"`
			Rain []*float64 `json:"precipitation_sum"`
		} `json:"daily"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&body); err != nil {
		return nil, fmt.Errorf("read the forecast: %w", err)
	}
	if len(body.Daily.Time) == 0 || len(body.Daily.Time) != len(body.Daily.Rain) {
		return nil, &StatusError{res.StatusCode}
	}
	days := make([]due.Rain, 0, len(body.Daily.Time))
	for i, d := range body.Daily.Time {
		if mm := body.Daily.Rain[i]; mm != nil {
			days = append(days, due.Rain{Date: d, Mm: *mm})
		}
	}
	return days, nil
}
