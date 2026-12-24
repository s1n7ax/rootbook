package server

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"log/slog"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/s1n7ax/rootbook/internal/store"
)

const (
	cookieName = "rootbook_session"
	freeTries  = 5 // wrong passwords in a row before further tries are refused
	firstWait  = time.Minute
	longestTry = 15 * time.Minute
)

// passwordRounds makes guessing a password from a copy of the database slow. The
// tests lower it.
var passwordRounds = 600_000

// guard slows down password guessing. It counts for every device together,
// because behind a proxy they all look the same; signed-in devices are not affected.
type guard struct {
	mu    sync.Mutex
	wrong int
	until time.Time
	now   func() time.Time
}

// try counts one try, or returns how long tries are still refused. It does both
// in one step, so guesses that are sent together cannot slip through.
func (g *guard) try(right bool) time.Duration {
	g.mu.Lock()
	defer g.mu.Unlock()
	if wait := g.until.Sub(g.now()); wait > 0 {
		return wait
	}
	if right {
		g.wrong = 0
		return 0
	}
	g.wrong++
	if over := g.wrong - freeTries; over >= 0 {
		g.until = g.now().Add(min(firstWait<<min(over, 10), longestTry))
	}
	return 0
}

// checkPassword signs every device out when the password setting was changed
// since the last start.
func checkPassword(ctx context.Context, s *store.Store, password string) error {
	saved, err := s.Meta(ctx, "password_check")
	if err != nil {
		return err
	}
	var salt []byte
	if len(saved) > 32 {
		if salt, err = hex.DecodeString(saved[:32]); err != nil {
			return err
		}
	} else {
		salt = make([]byte, 16)
		if _, err := rand.Read(salt); err != nil {
			return err
		}
	}
	key, err := pbkdf2.Key(sha256.New, password, salt, passwordRounds, 32)
	if err != nil {
		return err
	}
	current := hex.EncodeToString(salt) + hex.EncodeToString(key)
	if current == saved {
		return nil
	}
	if saved != "" {
		slog.Info("the password was changed, so every device has to sign in again")
	}
	if err := s.EndAllSessions(ctx); err != nil {
		return err
	}
	return s.SetMeta(ctx, "password_check", current)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Password string `json:"password"`
	}
	if !readJSON(w, r, 1<<12, &body) {
		return
	}
	given, want := sha256.Sum256([]byte(body.Password)), sha256.Sum256([]byte(s.password))
	right := subtle.ConstantTimeCompare(given[:], want[:]) == 1
	if wait := s.guard.try(right); wait > 0 {
		seconds := int(wait.Seconds()) + 1
		w.Header().Set("Retry-After", strconv.Itoa(seconds))
		fail(w, http.StatusTooManyRequests, "Too many wrong passwords. Try again in "+minutes(seconds)+".")
		return
	}
	if !right {
		slog.Warn("a wrong password was given")
		fail(w, http.StatusUnauthorized, "The password is wrong.")
		return
	}
	token, err := s.store.NewSession(r.Context())
	if err != nil {
		broken(w, err)
		return
	}
	setCookie(w, r, token)
	w.WriteHeader(http.StatusNoContent)
}

func minutes(seconds int) string {
	if seconds <= 60 {
		return "1 minute"
	}
	return strconv.Itoa((seconds+59)/60) + " minutes"
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if err := s.store.EndSession(r.Context(), token(r)); err != nil {
		broken(w, err)
		return
	}
	setCookie(w, r, "")
	w.WriteHeader(http.StatusNoContent)
}

// signedIn lets a request through only from a device that is signed in.
func (s *Server) signedIn(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		t := token(r)
		ok, renew, err := s.store.UseSession(r.Context(), t)
		if err != nil {
			broken(w, err)
			return
		}
		if !ok {
			fail(w, http.StatusUnauthorized, "Sign in first.")
			return
		}
		if renew {
			setCookie(w, r, t)
		}
		w.Header().Set("Cache-Control", "no-store")
		next(w, r)
	}
}

func token(r *http.Request) string {
	c, err := r.Cookie(cookieName)
	if err != nil {
		return ""
	}
	return c.Value
}

// setCookie keeps a device signed in, or signs it out when token is empty.
func setCookie(w http.ResponseWriter, r *http.Request, token string) {
	age := int(store.SessionLife.Seconds())
	if token == "" {
		age = -1
	}
	http.SetCookie(w, &http.Cookie{
		Name: cookieName, Value: token, Path: "/", MaxAge: age, HttpOnly: true, SameSite: http.SameSiteStrictMode,
		// The proxy in front of the app says whether the browser used HTTPS.
		Secure: r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https",
	})
}
