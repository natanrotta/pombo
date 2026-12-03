package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os/signal"
	"syscall"
	"time"

	"pingo/connector/internal/config"
	"pingo/connector/internal/crypt"
	"pingo/connector/internal/db"
	"pingo/connector/internal/wa"
)

const (
	convertCommand = "convert-content"
	// convertLockWait is short: the connector has to be stopped already.
	convertLockWait = 2 * time.Second
)

// runCommand refuses what it does not know. A typo must never start the sessions
// in the middle of a planned stop.
func runCommand(args []string, out io.Writer) error {
	switch {
	case len(args) == 1 && args[0] == convertCommand:
		return convertContent(out, false)
	case len(args) == 2 && args[0] == convertCommand && args[1] == "--apply":
		return convertContent(out, true)
	}
	return fmt.Errorf("usage: connector [%s [--apply]]", convertCommand)
}

// convertContent replaces the content that was stored encrypted, and only counts
// it without `apply`. Only a dump older than the rebuild has any: see
// "Read the content of a message", in infra/RUNBOOK.md. What it prints never
// has content.
func convertContent(out io.Writer, apply bool) error {
	databaseURL, key, err := config.LoadConversion()
	if err != nil {
		return fmt.Errorf("invalid environment:\n%w", err)
	}
	box, err := crypt.New(key)
	if err != nil {
		return fmt.Errorf("MESSAGE_ENCRYPTION_KEY: %w", err)
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	lock, err := db.AcquireLock(ctx, databaseURL, convertLockWait)
	if errors.Is(err, db.ErrLocked) {
		return fmt.Errorf("stop the connector first: %w", err)
	}
	if err != nil {
		return fmt.Errorf("session lock: %w", err)
	}
	defer lock.Release(context.Background())
	go watchLock(lock, slog.New(slog.NewJSONHandler(out, nil)))
	database, err := db.Open(ctx, databaseURL)
	if err != nil {
		return fmt.Errorf("database: %w", err)
	}
	defer database.Close()

	conversions, err := database.ConvertContent(ctx, func(value db.SealedValue) (string, error) {
		plain, err := box.Open(value.Context, value.Value)
		if err != nil || !value.IsProtobuf {
			return string(plain), err
		}
		return wa.EncodeRaw(plain), nil
	}, apply)
	var unreadable int
	for _, c := range conversions {
		unreadable += c.Unreadable
		if apply {
			_, _ = fmt.Fprintf(out, "%s: %d converted, %d unreadable\n", c.Column, c.Sealed-c.Unreadable, c.Unreadable)
		} else {
			_, _ = fmt.Fprintf(out, "%s: %d encrypted, %d of them unreadable\n", c.Column, c.Sealed, c.Unreadable)
		}
	}
	if err != nil {
		return err
	}
	if unreadable > 0 {
		return fmt.Errorf("%d values cannot be read with this key, and were not changed", unreadable)
	}
	if !apply {
		_, _ = fmt.Fprintln(out, "Nothing was changed. To convert them, add --apply.")
	}
	return nil
}
