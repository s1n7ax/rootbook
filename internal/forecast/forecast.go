// Package forecast gets the daily rain for the garden from Open-Meteo.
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

// Forecast is the coming rain. Days is nil when the forecast is missing.
type Forecast struct {
	FetchedAt string     `json:"fetchedAt"`
	Days      []due.Rain `json:"days"`
}

type place struct{ lat, lon, zone string }

// Client asks the weather service, and remembers its last answer.
type Client struct {
	url string
	now func() time.Time

	mu      sync.Mutex
	place   place
	last    Forecast
	at      time.Time
	failure time.Time
}

// New returns a client for the weather service at url.
func New(url string) *Client { return &Client{url: url, now: time.Now} }

// Get returns the forecast for the garden, or one without days when the garden
// has no location or the service cannot be reached.
func (c *Client) Get(ctx context.Context, s model.Settings) Forecast {
	if s.Latitude == nil || s.Longitude == nil {
		return Forecast{}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if p := (place{round(*s.Latitude), round(*s.Longitude), s.TimeZone}); p != c.place {
		c.place, c.last, c.at, c.failure = p, Forecast{}, time.Time{}, time.Time{}
	}
	now := c.now()
	if now.Sub(c.at) >= fresh && now.Sub(c.failure) >= retryGap {
		// The answer is kept for everybody, so the one who asked may leave.
		days, err := c.fetch(context.WithoutCancel(ctx))
		if err != nil {
			slog.Warn("the rain forecast cannot be loaded", "err", err)
			c.failure = now
		} else {
			c.last, c.at = Forecast{FetchedAt: now.UTC().Format(time.RFC3339), Days: days}, now
		}
	}
	if now.Sub(c.at) >= usable {
		return Forecast{}
	}
	return c.last
}

// round keeps 2 decimals, about 1 km, so the exact garden is never sent.
func round(f float64) string {
	return strconv.FormatFloat(math.Round(f*100)/100, 'f', 2, 64)
}

func (c *Client) fetch(ctx context.Context) ([]due.Rain, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	q := url.Values{
		"latitude": {c.place.lat}, "longitude": {c.place.lon}, "timezone": {c.place.zone},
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
