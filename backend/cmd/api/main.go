// Command api runs the AI fitness trainer backend.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Seif2001/ai-fitness-trainer/backend/internal/db"
	"github.com/Seif2001/ai-fitness-trainer/backend/internal/httpapi"
	"github.com/Seif2001/ai-fitness-trainer/backend/internal/store"
	"github.com/Seif2001/ai-fitness-trainer/backend/internal/trainer"
)

func main() {
	log := slog.New(slog.NewTextHandler(os.Stdout, nil))
	if err := run(log); err != nil {
		log.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		return errors.New("DATABASE_URL is not set")
	}
	if os.Getenv("ANTHROPIC_API_KEY") == "" {
		log.Warn("ANTHROPIC_API_KEY is not set: AI endpoints will fail unless an `ant auth login` profile exists")
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8787"
	}

	pool, err := db.Open(ctx, dbURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		return err
	}

	handler := httpapi.New(store.New(pool), trainer.New(), os.Getenv("APP_SHARED_SECRET"), log)
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		// Plan generation can take a couple of minutes.
		WriteTimeout: 5 * time.Minute,
	}
	errc := make(chan error, 1)
	go func() {
		log.Info("listening", "port", port)
		errc <- srv.ListenAndServe()
	}()
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shutdown)
}
