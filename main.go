// Rootbook keeps the records of one person's trees, and says when the next job
// on them is due. See docs/deploy.md for how to run it.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	_ "time/tzdata" // the container has no time zones of its own

	"github.com/s1n7ax/rootbook/internal/forecast"
	"github.com/s1n7ax/rootbook/internal/reminder"
	"github.com/s1n7ax/rootbook/internal/server"
	"github.com/s1n7ax/rootbook/internal/store"
	"github.com/s1n7ax/rootbook/web"
)

// MissingSettingError means that a setting without a default was not given.
type MissingSettingError struct{ Name string }

func (e *MissingSettingError) Error() string { return "set " + e.Name + " before starting Rootbook" }

func main() {
	if err := run(); err != nil {
		slog.Error("Rootbook stopped", "err", err)
		os.Exit(1)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	password := os.Getenv("ROOTBOOK_PASSWORD")
	if password == "" {
		return &MissingSettingError{"ROOTBOOK_PASSWORD"}
	}
	s, err := store.Open(setting("ROOTBOOK_DATA", "/data"))
	if err != nil {
		return err
	}
	defer s.Close()
	rain := forecast.New(setting("ROOTBOOK_FORECAST_URL", forecast.OpenMeteo))
	r, err := reminder.New(ctx, s, rain, &http.Client{Timeout: 30 * time.Second})
	if err != nil {
		return err
	}
	app, err := web.App()
	if err != nil {
		return err
	}
	srv, err := server.New(ctx, s, rain, r, app, password)
	if err != nil {
		return err
	}

	h := &http.Server{
		Addr: setting("ROOTBOOK_ADDR", ":8080"), Handler: srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute,
	}
	failed := make(chan error, 1)
	go func() { failed <- h.ListenAndServe() }()
	go r.Run(ctx)
	slog.Info("Rootbook is running", "addr", h.Addr)

	select {
	case err := <-failed:
		return fmt.Errorf("listen: %w", err)
	case <-ctx.Done():
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := h.Shutdown(ctx); err != nil && !errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	return nil
}

func setting(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}
