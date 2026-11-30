package config

import (
	"strings"
	"testing"
	"time"
)

func valid(t *testing.T) {
	t.Helper()
	t.Setenv("DATABASE_URL", "postgres://u:db-secret@h/d")
	// Only the conversion needs it.
	t.Setenv("MESSAGE_ENCRYPTION_KEY", "")
	t.Setenv("CONNECTOR_TOKEN", strings.Repeat("t", minTokenLength))
	for _, name := range []string{
		"CONNECTOR_ADDRESS", "LOG_LEVEL", "WATCHDOG_SILENCE_MINUTES", "PHONE_INACTIVE_ALERT_DAYS",
		"OUTREACH_PAUSE_HOURS", "SEND_GAP_MIN_MS", "SEND_GAP_MAX_MS", "SEND_MAX_PER_MINUTE", "SEND_TYPING",
	} {
		t.Setenv(name, "")
	}
}

func TestDefaults(t *testing.T) {
	valid(t)
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(cfg.Address, "127.0.0.1:") {
		t.Errorf("listens beyond the machine by default: %s", cfg.Address)
	}
	if cfg.Pace.GapMin != 2*time.Second || cfg.Pace.PerMinute != 12 || cfg.Pace.OutreachPause != 24*time.Hour {
		t.Errorf("pace: %+v", cfg.Pace)
	}
	if cfg.Session.PhoneInactiveAfter != 240*time.Hour || cfg.Session.SilenceLimit != 4*time.Hour {
		t.Errorf("session: %+v", cfg.Session)
	}
}

func TestEveryProblemIsReportedWithoutTheValues(t *testing.T) {
	valid(t)
	t.Setenv("DATABASE_URL", "")
	t.Setenv("CONNECTOR_TOKEN", "short-secret")
	t.Setenv("SEND_GAP_MIN_MS", "9000")
	t.Setenv("SEND_MAX_PER_MINUTE", "0")
	t.Setenv("SEND_TYPING", "yes")
	_, err := Load()
	if err == nil {
		t.Fatal("accepted a broken environment")
	}
	for _, want := range []string{
		"DATABASE_URL", "CONNECTOR_TOKEN", "SEND_GAP_MIN_MS", "SEND_MAX_PER_MINUTE", "SEND_TYPING",
	} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("%q does not mention %s", err, want)
		}
	}
	if strings.Contains(err.Error(), "secret") {
		t.Errorf("the error leaks a value: %q", err)
	}
}

func TestOnlyTheConversionNeedsTheKey(t *testing.T) {
	valid(t)
	if _, _, err := LoadConversion(); err == nil || !strings.Contains(err.Error(), "MESSAGE_ENCRYPTION_KEY") {
		t.Errorf("without the key: %v", err)
	}
	t.Setenv("CONNECTOR_TOKEN", "")
	t.Setenv("MESSAGE_ENCRYPTION_KEY", "key")
	databaseURL, key, err := LoadConversion()
	if err != nil || databaseURL == "" || key != "key" {
		t.Errorf("%q, %q, %v", databaseURL, key, err)
	}
}
