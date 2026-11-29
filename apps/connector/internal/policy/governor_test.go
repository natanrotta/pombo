package policy

import (
	"testing"
	"time"
)

func newGovernor(random float64) *Governor {
	g := NewGovernor(DefaultLimits())
	g.random = func() float64 { return random }
	return g
}

func TestBackoffGrowsAndStaysWithinItsJitter(t *testing.T) {
	low, high := newGovernor(0), newGovernor(1)
	wantHigh := []time.Duration{2, 4, 8, 16, 32, 64, 128, 256, 300, 300}
	for i, seconds := range wantHigh {
		want := seconds * time.Second
		gotHigh, _ := high.Next(false, now)
		gotLow, _ := low.Next(false, now)
		if gotHigh != want || gotLow != want/2 {
			t.Fatalf("attempt %d: got [%s, %s], want [%s, %s]", i, gotLow, gotHigh, want/2, want)
		}
	}
}

func TestBackoffNeverOverflows(t *testing.T) {
	g := newGovernor(1)
	for range 200 {
		if delay, _ := g.Next(false, now); delay <= 0 || delay > 5*time.Minute {
			t.Fatalf("delay %s out of range", delay)
		}
	}
}

func TestANetworkOutageIsRetriedForever(t *testing.T) {
	g := newGovernor(1)
	for range 500 {
		if _, verdict := g.Next(false, now); verdict != Reconnect {
			t.Fatalf("gave up on a transient failure: %v", verdict)
		}
	}
}

func TestUnknownFailuresAreCappedUntilAStableConnection(t *testing.T) {
	g := newGovernor(1)
	for i := 1; i < DefaultLimits().MaxUnknown; i++ {
		if _, verdict := g.Next(true, now); verdict != Reconnect {
			t.Fatalf("gave up too early, at %d", i)
		}
	}
	if _, verdict := g.Next(true, now); verdict != GiveUp {
		t.Fatalf("never gave up: %v", verdict)
	}

	g.Stable()
	if _, verdict := g.Next(true, now); verdict != Reconnect {
		t.Fatalf("a stable connection did not clear the count: %v", verdict)
	}
}

func TestUnknownFailuresGetMinutesBeforeGivingUp(t *testing.T) {
	var total time.Duration
	g := newGovernor(0) // the shortest waits
	for {
		delay, verdict := g.Next(true, now)
		if verdict == GiveUp {
			break
		}
		total += delay
	}
	if total < 5*time.Minute {
		t.Fatalf("gave up after only %s", total)
	}
}

func TestARestartDoesNotForgetTheStorm(t *testing.T) {
	g := newGovernor(0)
	if cooldown := g.Cooldown(now); cooldown != 0 {
		t.Fatalf("a fresh start waits %s", cooldown)
	}
	opens := []time.Time{now.Add(-2 * time.Hour)} // too old to count
	for i := range DefaultLimits().StormMax - 1 {
		opens = append(opens, now.Add(-time.Duration(i)*time.Minute))
	}
	g.Restore(opens)
	if cooldown := g.Cooldown(now); cooldown != 0 {
		t.Fatalf("tripped too early: %s", cooldown)
	}
	g.Opened(now)
	if cooldown := g.Cooldown(now); cooldown != DefaultLimits().StormCooldown {
		t.Fatalf("got %s", cooldown)
	}
	g.Reset()
	if cooldown := g.Cooldown(now); cooldown != 0 {
		t.Fatalf("a person asking to connect still waits %s", cooldown)
	}
}

func TestAFlappingSessionTripsTheStormBreaker(t *testing.T) {
	g := newGovernor(0)
	at := now
	for range DefaultLimits().StormMax {
		g.Opened(at)
		at = at.Add(time.Minute)
	}
	// A short-lived stable period must not reopen the floodgates.
	g.Stable()
	delay, verdict := g.Next(false, at)
	if verdict != Cooldown || delay != DefaultLimits().StormCooldown {
		t.Fatalf("got %s, %v", delay, verdict)
	}

	if _, verdict := g.Next(false, at.Add(time.Hour)); verdict != Reconnect {
		t.Fatalf("the breaker did not close after the window: %v", verdict)
	}
}

func TestResetIsAFreshStart(t *testing.T) {
	g := newGovernor(1)
	for range DefaultLimits().StormMax {
		g.Opened(now)
		g.Next(true, now)
	}
	g.Reset()
	if delay, verdict := g.Next(false, now); verdict != Reconnect || delay != 2*time.Second {
		t.Fatalf("got %s, %v", delay, verdict)
	}
}
