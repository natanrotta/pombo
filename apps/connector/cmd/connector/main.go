// Command connector owns Pingo's WhatsApp sessions. Exactly one instance runs at
// a time, and deploying it is always stop, then start: never a rolling update.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"pingo/connector/internal/config"
	"pingo/connector/internal/crypt"
	"pingo/connector/internal/db"
	"pingo/connector/internal/httpapi"
	"pingo/connector/internal/session"
)

const (
	bootTimeout = 90 * time.Second
	// lockWait is longer than Postgres takes to notice a dead owner.
	lockWait = 40 * time.Second
	// stopTimeout bounds the wait for sends in progress. Keep it below the
	// container's stop_grace_period.
	stopTimeout     = 25 * time.Second
	expireInterval  = time.Minute
	maintenanceTime = 30 * time.Second
)

func main() {
	if err := run(); err != nil {
		slog.New(slog.NewJSONHandler(os.Stderr, nil)).Error("connector stopped", "error", err.Error())
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("invalid environment:\n%w", err)
	}
	log := newLogger(cfg.LogLevel)
	box, err := crypt.New(cfg.EncryptionKey)
	if err != nil {
		return fmt.Errorf("MESSAGE_ENCRYPTION_KEY: %w", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	bootCtx, cancelBoot := context.WithTimeout(ctx, bootTimeout)
	defer cancelBoot()

	// The lock comes before everything that could touch a session.
	lock, err := db.AcquireLock(bootCtx, cfg.DatabaseURL, lockWait)
	if err != nil {
		return fmt.Errorf("session lock: %w", err)
	}
	defer lock.Release(context.Background())

	database, err := db.Open(bootCtx, cfg.DatabaseURL)
	if err != nil {
		return fmt.Errorf("database: %w", err)
	}
	defer database.Close()
	keys, err := db.OpenKeyStore(bootCtx, cfg.DatabaseURL, session.KeyStoreLogger(log))
	if err != nil {
		return fmt.Errorf("key store: %w", err)
	}
	defer func() { _ = keys.Close() }()
	if err := database.RecoverInterrupted(bootCtx); err != nil {
		return fmt.Errorf("recovering interrupted sends: %w", err)
	}

	// Listen before any session opens: a taken port must not cost a connection.
	listener, err := net.Listen("tcp", cfg.Address)
	if err != nil {
		return fmt.Errorf("listening: %w", err)
	}
	manager := session.NewManager(database, keys, box, cfg.Session, cfg.Pace, log)
	server := &http.Server{
		Handler:           httpapi.New(manager, database, box, cfg.Token, log).Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
	}

	go watchLock(lock, log)
	if err := manager.Resume(bootCtx); err != nil {
		return err
	}
	// Only now: a request in the middle of Resume could start a session twice.
	// Until here, callers wait in the listener's queue.
	serverFailed := make(chan error, 1)
	go func() {
		if err := server.Serve(listener); !errors.Is(err, http.ErrServerClosed) {
			serverFailed <- err
		}
	}()
	go expireStale(ctx, database, log)
	log.Info("connector started", "address", listener.Addr().String())

	select {
	case <-ctx.Done():
		log.Info("stopping")
	case err = <-serverFailed:
		err = fmt.Errorf("http server: %w", err)
	}

	stopCtx, cancelStop := context.WithTimeout(context.Background(), stopTimeout)
	defer cancelStop()
	// The sends in progress go first: a slow request, such as a download, must
	// not use up their time. New requests are refused from here on.
	manager.Stop(stopCtx)
	_ = server.Close()
	log.Info("every session is closed")
	return err
}

// watchLock ends the process at once when the lock is lost. A clean shutdown
// would keep the sockets open for seconds in which another instance may already
// own them, and that is what corrupts a session.
func watchLock(lock *db.Lock, log *slog.Logger) {
	<-lock.Lost()
	log.Error("the session lock was lost; exiting now")
	os.Exit(1)
}

func expireStale(ctx context.Context, database *db.DB, log *slog.Logger) {
	ticker := time.NewTicker(expireInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			runCtx, cancel := context.WithTimeout(ctx, maintenanceTime)
			if err := database.ExpireStale(runCtx); err != nil && ctx.Err() == nil {
				log.Error("could not expire stale messages", "error", err)
			}
			cancel()
		}
	}
}

func newLogger(level string) *slog.Logger {
	parsed := slog.LevelInfo
	// The API's extra levels (trace, fatal) fall back to info.
	_ = parsed.UnmarshalText([]byte(level))
	return slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: parsed}))
}
