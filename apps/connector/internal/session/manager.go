package session

import (
	"context"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"strings"
	"sync"
	"time"

	"go.mau.fi/whatsmeow/proto/waCompanionReg"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	waLog "go.mau.fi/whatsmeow/util/log"

	"pingo/connector/internal/crypt"
	"pingo/connector/internal/db"
	"pingo/connector/internal/outbox"
)

// bootSpread avoids every session knocking at the same instant.
const bootSpread = 10 * time.Second

// Manager owns every session of the process and its outbox worker.
type Manager struct {
	deps    deps
	pace    outbox.Pace
	fetcher *outbox.Fetcher
	log     *slog.Logger

	// The workers stop first, so a send in progress still has its socket.
	workersCtx   context.Context
	stopWorkers  context.CancelFunc
	sessionsCtx  context.Context
	stopSessions context.CancelFunc
	workers      sync.WaitGroup
	running      sync.WaitGroup

	mu       sync.Mutex
	stopped  bool
	sessions map[string]*Session
}

func NewManager(
	database *db.DB, keys *sqlstore.Container, box *crypt.Box, cfg Config, pace outbox.Pace, log *slog.Logger,
) *Manager {
	// What "Linked devices" shows on the phone. A custom platform would appear as
	// "Other device" and can break the pairing code.
	store.DeviceProps.Os = new("Linux")
	store.DeviceProps.PlatformType = waCompanionReg.DeviceProps_CHROME.Enum()

	m := &Manager{
		deps:     deps{db: database, keys: keys, box: box, cfg: cfg},
		pace:     pace,
		fetcher:  outbox.NewFetcher(),
		log:      log,
		sessions: make(map[string]*Session),
	}
	m.workersCtx, m.stopWorkers = context.WithCancel(context.Background())
	m.sessionsCtx, m.stopSessions = context.WithCancel(context.Background())
	return m
}

// Resume brings back every session that should be up. Call it once, after the
// lock is held and before any request is served.
func (m *Manager) Resume(ctx context.Context) error {
	if err := m.deps.db.SettleStale(ctx); err != nil {
		return fmt.Errorf("settling stale sessions: %w", err)
	}
	devices, err := m.deps.db.DevicesToResume(ctx, time.Now().Add(-m.deps.cfg.Limits.StormWindow))
	if err != nil {
		return fmt.Errorf("listing the sessions: %w", err)
	}
	for _, device := range devices {
		wake := rand.N(bootSpread)
		// A temporary ban outlives a restart.
		if untilBanEnds := time.Until(device.ResumeAt); untilBanEnds > wake {
			wake = untilBanEnds
		}
		m.mu.Lock()
		// A second supervisor on the same keys would fight the first one.
		if m.sessions[device.ID] == nil {
			m.add(device, &wake)
		}
		m.mu.Unlock()
	}
	m.log.Info("resuming sessions", "count", len(devices))
	m.reportOrphans(ctx)
	return nil
}

// reportOrphans only reports. Keys are never deleted automatically: a wrong
// guess would cost a pairing.
func (m *Manager) reportOrphans(ctx context.Context) {
	stored, err := m.deps.keys.GetAllDevices(ctx)
	if err != nil {
		m.log.Warn("could not list the stored keys", "error", err)
		return
	}
	linked, err := m.deps.db.LinkedJIDs(ctx)
	if err != nil {
		m.log.Warn("could not list the linked devices", "error", err)
		return
	}
	orphans := 0
	for _, device := range stored {
		if !linked[device.GetJID().String()] {
			orphans++
		}
	}
	if orphans > 0 {
		m.log.Warn("there are keys no device refers to", "count", orphans)
	}
}

// Get returns the session of a device, starting its supervisor (idle) the first
// time. It returns db.ErrNotFound for an unknown device.
func (m *Manager) Get(ctx context.Context, deviceID string) (*Session, error) {
	m.mu.Lock()
	session := m.sessions[deviceID]
	m.mu.Unlock()
	if session != nil {
		return session, nil
	}
	device, err := m.deps.db.FindDevice(ctx, deviceID)
	if err != nil {
		return nil, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.stopped {
		return nil, ErrStopping
	}
	if session := m.sessions[deviceID]; session != nil {
		return session, nil // another request got here first
	}
	return m.add(device, nil), nil
}

// add needs m.mu.
func (m *Manager) add(device db.Device, wake *time.Duration) *Session {
	session := newSession(device, m.deps, m.log)
	m.sessions[device.ID] = session
	m.running.Go(func() { session.run(m.sessionsCtx, wake) })

	worker := outbox.NewWorker(
		device.ID, session, m.deps.db, m.deps.box, m.fetcher, m.pace, session.log)
	m.workers.Go(func() { worker.Run(m.workersCtx) })
	return session
}

// Status counts the sessions, for the status endpoint.
func (m *Manager) Status() (total, connected int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, session := range m.sessions {
		if session.isOnline() {
			connected++
		}
	}
	return len(m.sessions), connected
}

// Stop lets the sends in progress finish, then closes every socket WITHOUT
// logging out: the keys stay valid and the next boot needs no pairing. It gives
// up waiting when ctx ends.
func (m *Manager) Stop(ctx context.Context) {
	m.mu.Lock()
	m.stopped = true
	m.mu.Unlock()

	m.stopWorkers()
	if !waitFor(ctx, &m.workers) {
		m.log.Warn("stopping with a send in progress; it will show as uncertain")
	}
	m.stopSessions()
	// The sockets close even when the time is over: they must be gone before the
	// lock is released.
	m.running.Wait()
}

func waitFor(ctx context.Context, group *sync.WaitGroup) bool {
	done := make(chan struct{})
	go func() {
		group.Wait()
		close(done)
	}()
	select {
	case <-done:
		return true
	case <-ctx.Done():
		return false
	}
}

// logger sends whatsmeow's warnings and errors to ours. Its info and debug
// lines are dropped, because they print phone numbers and whole stanzas.
type logger struct{ log *slog.Logger }

func whatsmeowLogger(log *slog.Logger) waLog.Logger { return logger{log} }

// KeyStoreLogger is for the key store, which logs outside any session.
func KeyStoreLogger(log *slog.Logger) waLog.Logger { return logger{log} }

// The formatted text can contain JIDs, so only the template is logged.
func (l logger) Warnf(msg string, _ ...any)  { l.log.Warn("whatsmeow: " + template(msg)) }
func (l logger) Errorf(msg string, _ ...any) { l.log.Error("whatsmeow: " + template(msg)) }
func (l logger) Infof(string, ...any)        {}
func (l logger) Debugf(string, ...any)       {}
func (l logger) Sub(module string) waLog.Logger {
	return logger{l.log.With("module", module)}
}

func template(msg string) string { return strings.TrimSpace(msg) }
