// Package config reads the environment once, at boot.
package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"time"

	"pingo/connector/internal/outbox"
	"pingo/connector/internal/policy"
	"pingo/connector/internal/session"
)

type Config struct {
	DatabaseURL string
	// Token authenticates the API. Address must never be public: whoever has
	// both controls every paired number.
	Token    string
	Address  string
	LogLevel string
	Session  session.Config
	Pace     outbox.Pace
}

const minTokenLength = 32

// Load reports every problem at once, and never a value: these are secrets.
func Load() (Config, error) {
	env := reader{}
	cfg := Config{
		DatabaseURL: env.required("DATABASE_URL"),
		Token:       env.required("CONNECTOR_TOKEN"),
		Address:     env.text("CONNECTOR_ADDRESS", "127.0.0.1:4455"),
		LogLevel:    env.text("LOG_LEVEL", "info"),
		Session: session.Config{
			Limits:             policy.DefaultLimits(),
			SilenceLimit:       env.positive("WATCHDOG_SILENCE_MINUTES", 240, time.Minute),
			PhoneInactiveAfter: env.positive("PHONE_INACTIVE_ALERT_DAYS", 10, 24*time.Hour),
			OutreachPause:      env.positive("OUTREACH_PAUSE_HOURS", 24, time.Hour),
		},
		Pace: outbox.Pace{
			GapMin:    env.positive("SEND_GAP_MIN_MS", 2000, time.Millisecond),
			GapMax:    env.positive("SEND_GAP_MAX_MS", 6000, time.Millisecond),
			PerMinute: env.count("SEND_MAX_PER_MINUTE", 12),
			Typing:    env.flag("SEND_TYPING"),
		},
	}
	cfg.Pace.OutreachPause = cfg.Session.OutreachPause

	if cfg.Token != "" && len(cfg.Token) < minTokenLength {
		env.fail("CONNECTOR_TOKEN must have at least %d characters", minTokenLength)
	}
	if cfg.Pace.GapMin > cfg.Pace.GapMax {
		env.fail("SEND_GAP_MIN_MS must be <= SEND_GAP_MAX_MS")
	}
	return cfg, errors.Join(env.errs...)
}

// LoadConversion reads what `convert-content` needs: the database, and the key
// that the stored messages were sealed with.
func LoadConversion() (databaseURL, key string, err error) {
	env := reader{}
	databaseURL, key = env.required("DATABASE_URL"), env.required("MESSAGE_ENCRYPTION_KEY")
	return databaseURL, key, errors.Join(env.errs...)
}

type reader struct{ errs []error }

func (r *reader) fail(format string, args ...any) {
	r.errs = append(r.errs, fmt.Errorf(format, args...))
}

func (r *reader) text(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func (r *reader) required(name string) string {
	value := os.Getenv(name)
	if value == "" {
		r.fail("%s is required", name)
	}
	return value
}

func (r *reader) count(name string, fallback int) int {
	value := os.Getenv(name)
	if value == "" {
		return fallback
	}
	number, err := strconv.Atoi(value)
	if err != nil || number <= 0 {
		r.fail("%s must be a positive integer", name)
		return fallback
	}
	return number
}

func (r *reader) positive(name string, fallback int, unit time.Duration) time.Duration {
	return time.Duration(r.count(name, fallback)) * unit
}

func (r *reader) flag(name string) bool {
	switch os.Getenv(name) {
	case "true":
		return true
	case "", "false":
	default:
		r.fail("%s must be true or false", name)
	}
	return false
}
