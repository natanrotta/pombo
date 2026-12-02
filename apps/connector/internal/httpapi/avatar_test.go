package httpapi

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestPaceSpacesTheTurnsOfEachNumber(t *testing.T) {
	p := newPace(50 * time.Millisecond)
	start := time.Now()
	for range 3 {
		if err := p.wait(t.Context(), "a"); err != nil {
			t.Fatal(err)
		}
	}
	if elapsed := time.Since(start); elapsed < 100*time.Millisecond {
		t.Errorf("three turns in %s", elapsed)
	}

	// Another number does not wait for this one.
	start = time.Now()
	if err := p.wait(t.Context(), "b"); err != nil || time.Since(start) > 20*time.Millisecond {
		t.Errorf("waited %s, %v", time.Since(start), err)
	}
}

func TestPaceGivesUpWithItsCaller(t *testing.T) {
	p := newPace(100 * time.Millisecond)
	_ = p.wait(t.Context(), "a")
	ctx, cancel := context.WithCancel(t.Context())
	time.AfterFunc(10*time.Millisecond, cancel)
	if err := p.wait(ctx, "a"); !errors.Is(err, context.Canceled) {
		t.Errorf("got %v", err)
	}
}

func TestPaceRefusesATurnPastTheDeadline(t *testing.T) {
	p := newPace(time.Hour)
	_ = p.wait(t.Context(), "a")
	before := p.next["a"]
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	if err := p.wait(ctx, "a"); !errors.Is(err, errAvatarBusy) {
		t.Fatalf("got %v", err)
	}
	if !p.next["a"].Equal(before) {
		t.Error("a refused turn pushed the next ones")
	}
}

func TestOnlyWhatsAppServesThePhotos(t *testing.T) {
	for address, want := range map[string]bool{
		"https://pps.whatsapp.net/v/t61/photo.jpg?oh=1": true,
		"https://whatsapp.net/a":                        true,
		"http://pps.whatsapp.net/a":                     false,
		"https://pps.whatsapp.net:8443/a":               false,
		"https://whatsapp.net.example.com/a":            false,
		"https://evilwhatsapp.net/a":                    false,
		"https://169.254.169.254/latest":                false,
		"not a url":                                     false,
	} {
		if got := isWhatsAppMedia(address); got != want {
			t.Errorf("%s: %v", address, got)
		}
	}
}
