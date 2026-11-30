package policy

import (
	"math/rand/v2"
	"time"
)

// Limits bound how hard a session may knock on WhatsApp's door.
type Limits struct {
	BaseDelay time.Duration
	MaxDelay  time.Duration
	// UnknownBaseDelay replaces BaseDelay after an unmapped failure. Those retries
	// are capped, so they are spread over minutes: a hiccup on WhatsApp's side can
	// pass, and a session that will never work knocks less.
	UnknownBaseDelay time.Duration
	// MaxUnknown consecutive unmapped failures hand the session to a person.
	MaxUnknown int
	// More than StormMax connections within StormWindow is a reconnect storm: the
	// next attempt waits at least StormCooldown.
	StormMax      int
	StormWindow   time.Duration
	StormCooldown time.Duration
	// StableAfter is how long a connection must last before past failures are
	// forgotten. Resetting on every open would let a flapping session reconnect at
	// full speed forever.
	StableAfter time.Duration
}

func DefaultLimits() Limits {
	return Limits{
		BaseDelay:        2 * time.Second,
		MaxDelay:         5 * time.Minute,
		UnknownBaseDelay: 30 * time.Second,
		MaxUnknown:       6,
		StormMax:         12,
		StormWindow:      time.Hour,
		StormCooldown:    30 * time.Minute,
		StableAfter:      2 * time.Minute,
	}
}

type Verdict int

const (
	// Reconnect after the returned delay.
	Reconnect Verdict = iota
	// Cooldown is Reconnect with the storm breaker open.
	Cooldown
	// GiveUp: only a person can restart the session.
	GiveUp
)

// Governor paces the reconnections of one session. It is not safe for
// concurrent use: the session's own goroutine owns it.
type Governor struct {
	limits   Limits
	random   func() float64
	failures int
	unknown  int
	opens    []time.Time
}

func NewGovernor(limits Limits) *Governor {
	return &Governor{limits: limits, random: rand.Float64}
}

// Opened records a connection that reached WhatsApp. Failed dials do not count:
// with the network down there is nobody to hammer.
func (g *Governor) Opened(now time.Time) {
	g.opens = append(g.recent(now), now)
}

// Restore loads the connections made before the process restarted. Otherwise a
// process that keeps restarting would log in again every time, with no limit.
func (g *Governor) Restore(opens []time.Time) {
	g.opens = append(g.opens, opens...)
}

// Cooldown is how long the storm breaker holds the next attempt, 0 when closed.
func (g *Governor) Cooldown(now time.Time) time.Duration {
	g.opens = g.recent(now)
	if len(g.opens) < g.limits.StormMax {
		return 0
	}
	return g.limits.StormCooldown
}

// Stable forgets past failures after a connection proved itself.
func (g *Governor) Stable() {
	g.failures = 0
	g.unknown = 0
}

// Reset is for a person asking to connect: a fresh start, storm included.
func (g *Governor) Reset() {
	g.Stable()
	g.opens = nil
}

// Next returns what to do after a drop.
func (g *Governor) Next(unknown bool, now time.Time) (time.Duration, Verdict) {
	base := g.limits.BaseDelay
	if unknown {
		base = g.limits.UnknownBaseDelay
		g.unknown++
		if g.unknown >= g.limits.MaxUnknown {
			return 0, GiveUp
		}
	}
	delay := g.backoff(base)
	g.failures++

	if cooldown := g.Cooldown(now); cooldown > 0 {
		return max(delay, cooldown), Cooldown
	}
	return delay, Reconnect
}

// backoff is exponential with equal jitter, in [d/2, d]: never close to zero,
// and never in lockstep across sessions.
func (g *Governor) backoff(base time.Duration) time.Duration {
	delay := g.limits.MaxDelay
	if g.failures < 20 { // further on, the shift would overflow
		delay = min(base<<g.failures, g.limits.MaxDelay)
	}
	half := delay / 2
	return half + time.Duration(g.random()*float64(half))
}

func (g *Governor) recent(now time.Time) []time.Time {
	kept := g.opens[:0]
	for _, at := range g.opens {
		if now.Sub(at) < g.limits.StormWindow {
			kept = append(kept, at)
		}
	}
	return kept
}
