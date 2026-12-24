package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"time"
)

// SessionLife is how long a device stays signed in without being used. Browsers
// keep a cookie for 400 days at most.
const SessionLife = 400 * 24 * time.Hour

// NewSession signs a device in and returns its token. Only a hash is stored.
func (s *Store) NewSession(ctx context.Context) (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	token := base64.RawURLEncoding.EncodeToString(b)
	_, err := s.db.ExecContext(ctx, `INSERT INTO sessions (token_hash, seen_at) VALUES (?, ?)`, HashToken(token), now())
	return token, err
}

// HashToken returns what is stored of a session's token.
func HashToken(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

// UseSession reports whether a token is signed in, and whether its cookie should
// be sent again because a day has passed since the last time.
func (s *Store) UseSession(ctx context.Context, token string) (ok, renew bool, err error) {
	var seen string
	rows, err := s.db.QueryContext(ctx, `SELECT seen_at FROM sessions WHERE token_hash = ?`, HashToken(token))
	if err != nil {
		return false, false, err
	}
	for rows.Next() {
		if err := rows.Scan(&seen); err != nil {
			rows.Close()
			return false, false, err
		}
	}
	if err := rows.Err(); err != nil || seen == "" {
		return false, false, err
	}
	at, err := time.Parse(time.RFC3339, seen)
	if err != nil || time.Since(at) > SessionLife {
		return false, false, err
	}
	if time.Since(at) < 24*time.Hour {
		return true, false, nil
	}
	_, err = s.db.ExecContext(ctx, `UPDATE sessions SET seen_at = ? WHERE token_hash = ?`, now(), HashToken(token))
	return true, true, err
}

// EndSession signs a device out and forgets its push subscriptions.
func (s *Store) EndSession(ctx context.Context, token string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, HashToken(token))
	return err
}

// EndAllSessions signs every device out.
func (s *Store) EndAllSessions(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions`)
	return err
}

// Subscription is where a device receives push messages. RemindedOn is the last
// day it got a reminder.
type Subscription struct {
	Endpoint   string
	P256dh     string
	Auth       string
	Session    string
	RemindedOn string
}

// SaveSubscription stores a device's subscription. One that is known already
// keeps the day of its last reminder.
func (s *Store) SaveSubscription(ctx context.Context, sub Subscription) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO subscriptions (endpoint, p256dh, auth, session, reminded_on) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, session = excluded.session`,
		sub.Endpoint, sub.P256dh, sub.Auth, sub.Session, sub.RemindedOn)
	return err
}

// Subscriptions returns every subscription, or those of one session.
func (s *Store) Subscriptions(ctx context.Context, session string) ([]Subscription, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT endpoint, p256dh, auth, session, reminded_on FROM subscriptions WHERE ? IN ('', session)`, session)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var subs []Subscription
	for rows.Next() {
		var x Subscription
		if err := rows.Scan(&x.Endpoint, &x.P256dh, &x.Auth, &x.Session, &x.RemindedOn); err != nil {
			return nil, err
		}
		subs = append(subs, x)
	}
	return subs, rows.Err()
}

// MarkReminded records that a subscription needs no more reminders on a day.
func (s *Store) MarkReminded(ctx context.Context, endpoint, day string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE subscriptions SET reminded_on = ? WHERE endpoint = ?`, day, endpoint)
	return err
}

// DeleteSubscription forgets a subscription.
func (s *Store) DeleteSubscription(ctx context.Context, endpoint string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM subscriptions WHERE endpoint = ?`, endpoint)
	return err
}
