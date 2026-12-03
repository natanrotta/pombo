// Package session keeps each WhatsApp session alive, and knows when to stop.
//
// One goroutine per device owns its connection: commands, WhatsApp events and
// timers all reach it through channels, so no two of them can ever open, close
// or reconnect the same session at once.
package session

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"

	"pingo/connector/internal/db"
	"pingo/connector/internal/policy"
	"pingo/connector/internal/wa"
)

// Errors the HTTP API maps to a status.
var (
	ErrNotConnected     = errors.New("the session is not connected")
	ErrAlreadyConnected = errors.New("the session is already connected")
	ErrAlreadyPaired    = errors.New("the number is already paired")
	ErrPairingNotReady  = errors.New("WhatsApp did not start the pairing in time")
	ErrTempBanned       = errors.New("the number is temporarily banned")
	ErrStopping         = errors.New("the connector is stopping")
)

const (
	tickInterval = 15 * time.Second
	// loginTimeout covers the whole handshake; the key upload after the first
	// pairing makes it slow.
	loginTimeout = 90 * time.Second
	// pairedFallback reopens a session that just paired if the 515 that should
	// trigger it never arrives.
	pairedFallback = 15 * time.Second
	logoutTimeout  = 20 * time.Second
	dbTimeout      = 10 * time.Second
	// dbRetry is how often a session that is ready to start checks a database
	// that is down.
	dbRetry = 15 * time.Second

	phoneTouchEvery = time.Hour
	phoneAlertEvery = 24 * time.Hour
)

var errInvalidJID = errors.New("invalid stored JID")

// Config is what an operator can tune.
type Config struct {
	Limits policy.Limits
	// SilenceLimit recycles a connected socket that has delivered nothing for
	// this long. It may answer pings and still be deaf.
	SilenceLimit time.Duration
	// PhoneInactiveAfter raises an alert: WhatsApp unlinks the companion after
	// about 14 days without the main phone.
	PhoneInactiveAfter time.Duration
	OutreachPause      time.Duration
}

type deps struct {
	db   *db.DB
	keys *sqlstore.Container
	cfg  Config
}

// signal is something that happened on a client. Signals from a client that has
// been replaced are dropped.
type signal struct {
	client   *whatsmeow.Client
	decision *policy.Decision
	up       bool
	pairing  *whatsmeow.QRChannelItem
}

type command struct {
	run    func(ctx context.Context) error
	result chan error
}

// Session supervises one device.
type Session struct {
	id   string
	deps deps
	log  *slog.Logger

	commands chan command
	signals  chan signal
	done     chan struct{}

	// Written by the supervisor, read by the HTTP API and the outbox worker.
	mu     sync.RWMutex
	client *whatsmeow.Client
	online bool
	qr     string

	// Written by whatsmeow's goroutines.
	lastEvent   atomic.Int64
	phoneSeen   atomic.Int64
	phoneStored atomic.Int64
	groupNames  sync.Map

	// Owned by the supervisor goroutine alone.
	governor      *policy.Governor
	retry         *time.Timer
	retryPending  bool
	openedAt      time.Time
	upAt          time.Time
	proven        bool
	pairing       context.CancelFunc
	justPaired    bool // the 515 that ends a pairing is still expected
	bannedUntil   time.Time
	status        policy.Status
	reason        string
	unsaved       *db.StatusChange
	phoneAlertAt  time.Time
	stormReported bool
}

func newSession(device db.Device, d deps, log *slog.Logger) *Session {
	s := &Session{
		id:       device.ID,
		deps:     d,
		log:      log.With("deviceId", device.ID),
		commands: make(chan command),
		signals:  make(chan signal, 64),
		done:     make(chan struct{}),
		governor: policy.NewGovernor(d.cfg.Limits),
		retry:    time.NewTimer(time.Hour),

		bannedUntil: device.ResumeAt,
		status:      device.Status,
		reason:      device.StatusReason,
		// A process that keeps restarting must not repeat the alert.
		stormReported: device.StatusReason == "reconnect_storm",
	}
	s.retry.Stop()
	s.governor.Restore(device.RecentConnections)
	seen := device.PhoneLastSeenAt
	if seen.IsZero() {
		seen = time.Now()
	}
	s.phoneSeen.Store(seen.UnixNano())
	s.phoneStored.Store(seen.UnixNano())
	return s
}

// ---------------------------------------------------------------------------
// Called from other goroutines
// ---------------------------------------------------------------------------

// Client returns the client only while it can send.
func (s *Session) Client() *whatsmeow.Client {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if !s.online {
		return nil
	}
	return s.client
}

// QR returns the pairing code on screen, or "" when there is none.
func (s *Session) QR() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.qr
}

// Connect is a person asking for the session to be up: past failures are
// forgotten. Without keys it starts a pairing.
func (s *Session) Connect(ctx context.Context) error {
	return s.do(ctx, func(ctx context.Context) error {
		if s.isOnline() {
			return ErrAlreadyConnected
		}
		if time.Now().Before(s.bannedUntil) {
			return ErrTempBanned // knocking during a ban can make it longer
		}
		s.governor.Reset()
		s.stormReported = false
		if s.pairing != nil {
			return nil
		}
		return s.start(ctx, true)
	})
}

// Pause closes the socket and keeps the keys: connecting again needs no QR.
func (s *Session) Pause(ctx context.Context) error {
	return s.do(ctx, func(context.Context) error {
		s.close()
		s.setStatus(db.StatusChange{Status: policy.Disconnected, Reason: "paused", AutoConnect: new(false)})
		return nil
	})
}

// Logout unlinks the companion and erases its keys. It always ends unlinked: if
// WhatsApp cannot be told, the entry stays on the phone until removed there.
func (s *Session) Logout(ctx context.Context) error {
	return s.do(ctx, func(ctx context.Context) error {
		client, err := s.loadClient(ctx)
		if err != nil {
			return err
		}
		if client.Store.ID != nil {
			told := false
			if s.isOnline() {
				logoutCtx, cancel := context.WithTimeout(ctx, logoutTimeout)
				err := client.Logout(logoutCtx)
				cancel()
				told = err == nil
				if err != nil {
					s.log.Warn("WhatsApp did not confirm the logout; erasing the keys anyway", "error", err)
				}
			}
			if !told {
				s.close()
				if err := client.Store.Delete(ctx); err != nil {
					return fmt.Errorf("erasing the keys: %w", err)
				}
			}
		}
		s.close()
		s.forgetClient()
		s.setStatus(db.StatusChange{
			Status: policy.LoggedOut, Reason: "unlinked", AutoConnect: new(false), Unlink: true,
		})
		return nil
	})
}

// PairingCode starts a pairing if needed and returns the 8-character code to
// type on the phone.
func (s *Session) PairingCode(ctx context.Context, phone string) (string, error) {
	if err := s.Connect(ctx); err != nil {
		return "", err
	}
	// The code is only accepted after WhatsApp sent the first QR.
	for s.QR() == "" {
		if s.Client() != nil {
			return "", ErrAlreadyPaired
		}
		select {
		case <-ctx.Done():
			return "", ErrPairingNotReady
		case <-s.done:
			return "", ErrStopping
		case <-time.After(200 * time.Millisecond):
		}
	}
	s.mu.RLock()
	client := s.client
	s.mu.RUnlock()
	if client == nil {
		return "", ErrPairingNotReady
	}
	// WhatsApp validates this name and rejects custom ones.
	return client.PairPhone(ctx, phone, true, whatsmeow.PairClientChrome, "Chrome (Linux)")
}

func (s *Session) do(ctx context.Context, run func(context.Context) error) error {
	cmd := command{run: run, result: make(chan error, 1)}
	select {
	case s.commands <- cmd:
	case <-s.done:
		return ErrStopping
	case <-ctx.Done():
		return ctx.Err()
	}
	// Once accepted it runs to the end, even if the caller has left.
	return <-cmd.result
}

func (s *Session) notify(sig signal) {
	select {
	case s.signals <- sig:
	case <-s.done:
	}
}

// ---------------------------------------------------------------------------
// The supervisor
// ---------------------------------------------------------------------------

// run supervises until ctx ends. wake is when to open a session that should be
// up; nil leaves it idle until a command.
func (s *Session) run(ctx context.Context, wake *time.Duration) {
	defer close(s.done)
	defer s.retry.Stop()
	if wake != nil {
		s.scheduleBoot(*wake, time.Now())
	}
	ticker := time.NewTicker(tickInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			wasUp := s.isOnline() || s.retryPending || !s.openedAt.IsZero()
			s.close()
			if wasUp && !time.Now().Before(s.bannedUntil) {
				// The intent stays, so the next boot resumes it. During a ban the row
				// keeps its end date.
				s.setStatus(db.StatusChange{Status: policy.Disconnected, Reason: "connector_stopped"})
			}
			return
		case cmd := <-s.commands:
			cmd.result <- cmd.run(ctx)
		case sig := <-s.signals:
			s.handle(ctx, sig)
		case <-s.retry.C:
			s.retryPending = false
			s.resume(ctx)
		case <-ticker.C:
			s.tick(time.Now())
		}
	}
}

// resume is an automatic start. It never pairs: a QR code nobody asked for
// helps no one.
func (s *Session) scheduleBoot(wake time.Duration, now time.Time) {
	if cooldown := s.governor.Cooldown(now); cooldown > wake {
		wake = cooldown
		if !now.Before(s.bannedUntil) { // during a ban, the row keeps its end date
			s.reportStorm(policy.Decision{
				Status: policy.Connecting, Reason: "connector_restarted",
			}, wake)
		}
	}
	s.schedule(wake)
}

func (s *Session) resume(ctx context.Context) {
	// Without the database nothing that arrives could be saved, nor the keys
	// updated. Waiting costs nothing; connecting again and again could cost the
	// number.
	pingCtx, cancel := context.WithTimeout(ctx, dbTimeout)
	err := s.deps.db.Ping(pingCtx)
	cancel()
	if err != nil {
		s.log.Error("waiting for the database to start the session", "error", err)
		s.close()
		s.schedule(dbRetry)
		return
	}
	err = s.start(ctx, false)
	if err == nil || errors.Is(err, db.ErrNotFound) {
		return
	}
	s.log.Error("could not start the session", "error", err)
	s.reconnect(policy.Decision{
		Status: policy.Connecting, Reason: "start_failed",
		// This one never fixes itself.
		Unknown: errors.Is(err, errInvalidJID),
	})
}

// start opens the session: a login with the stored keys or, when a person asked
// for it and there are no keys, a new pairing.
func (s *Session) start(ctx context.Context, mayPair bool) error {
	s.close()
	client, err := s.loadClient(ctx)
	if err != nil {
		return err
	}
	if client.Store.ID == nil {
		if !mayPair {
			return nil
		}
		return s.startPairing(ctx, client)
	}

	s.setStatus(db.StatusChange{
		Status: policy.Connecting, Reason: s.connectingReason(), AutoConnect: new(true),
	})
	s.openedAt = time.Now()
	// ctx must outlive this call: whatsmeow handles events with it.
	if err := client.ConnectContext(ctx); err != nil {
		s.log.Warn("could not reach WhatsApp", "error", err)
		s.openedAt = time.Time{}
		s.reconnect(policy.ClassifyDial(err))
		return nil
	}
	s.governor.Opened(s.openedAt)
	return nil
}

func (s *Session) startPairing(ctx context.Context, client *whatsmeow.Client) error {
	pairingCtx, cancel := context.WithCancel(ctx)
	items, err := client.GetQRChannel(pairingCtx)
	if err != nil {
		cancel()
		return err
	}
	if err := client.ConnectContext(ctx); err != nil {
		cancel()
		s.forgetClient()
		s.setStatus(db.StatusChange{Status: policy.Disconnected, Reason: "network_unavailable"})
		return nil
	}
	s.pairing = cancel
	s.openedAt = time.Now()
	s.setStatus(db.StatusChange{Status: policy.Connecting, Reason: "pairing"})
	go func() {
		for {
			select {
			case item, open := <-items:
				if !open {
					return
				}
				s.notify(signal{client: client, pairing: &item})
			case <-pairingCtx.Done():
				return
			}
		}
	}()
	return nil
}

func (s *Session) handle(ctx context.Context, sig signal) {
	if sig.client != s.current() {
		return
	}
	switch {
	case sig.up:
		s.onUp(sig.client)
	case sig.pairing != nil:
		s.onPairing(*sig.pairing)
	case sig.decision != nil:
		s.onDecision(ctx, *sig.decision)
	}
}

func (s *Session) onUp(client *whatsmeow.Client) {
	// whatsmeow keeps IsLoggedIn true after a Disconnect, so only a login newer
	// than this connection counts. Otherwise late news from the previous one
	// would mark a half-open socket as ready to send.
	if s.openedAt.IsZero() || !client.IsConnected() || client.LastSuccessfulConnect.Before(s.openedAt) {
		return
	}
	now := time.Now()
	s.upAt, s.proven = now, false
	s.lastEvent.Store(now.UnixNano())
	s.bannedUntil = time.Time{}
	s.cancelRetry()
	s.endPairing()
	s.setOnline(true)
	s.setStatus(db.StatusChange{
		Status: policy.Connected, Identifier: client.Store.GetJID().User, AutoConnect: new(true),
	})
}

func (s *Session) onPairing(item whatsmeow.QRChannelItem) {
	if s.pairing == nil {
		return // paused or restarted meanwhile
	}
	switch item.Event {
	case whatsmeow.QRChannelEventCode:
		s.setQR(item.Code)
		s.setStatus(db.StatusChange{Status: policy.QRPending, Reason: "pairing"})
	case whatsmeow.QRChannelSuccess.Event:
		// A 515 follows and reopens the session. This covers the case where the
		// connection dies before it.
		s.endPairing()
		s.justPaired = true
		s.schedule(pairedFallback)
		s.setStatus(db.StatusChange{Status: policy.Connecting, Reason: "paired", AutoConnect: new(true)})
	case whatsmeow.QRChannelEventPasskeyRequest, whatsmeow.QRChannelEventPasskeyResponse:
		// Answering needs a passkey used on web.whatsapp.com, which a server
		// cannot do.
		s.failPairing(policy.NeedsOperator, "passkey_required")
	case whatsmeow.QRChannelTimeout.Event:
		s.failPairing(policy.Disconnected, "pairing_timeout")
	case whatsmeow.QRChannelScannedWithoutMultidevice.Event:
		// The same QR is still valid.
	case whatsmeow.QRChannelClientOutdated.Event:
		// Arrives as a decision too, with the right status.
	default:
		s.log.Warn("pairing failed", "event", item.Event, "error", item.Error)
		s.failPairing(policy.Disconnected, "pairing_failed")
	}
}

func (s *Session) failPairing(status policy.Status, reason string) {
	s.close()
	s.forgetClient()
	s.setStatus(db.StatusChange{Status: status, Reason: reason, AutoConnect: new(false)})
}

func (s *Session) onDecision(ctx context.Context, decision policy.Decision) {
	client := s.current()
	s.log.Warn("session event",
		"reason", decision.Reason, "code", decision.Code, "next", decision.Status)

	switch decision.Action {
	case policy.RetryNow:
		// The news of the pairing and this signal can arrive in either order.
		if s.justPaired || s.pairing != nil {
			s.justPaired = false
			s.resume(ctx)
			return
		}
		// At any other time, obeying at once could become a loop without a pause.
		decision.Reason, decision.Unknown = "stream_error", true
		s.retryAfter(client, decision)

	case policy.Retry:
		s.retryAfter(client, decision)

	case policy.Wait:
		s.close()
		s.schedule(decision.Wait)
		until := time.Now().Add(decision.Wait)
		s.bannedUntil = until
		s.setStatus(db.StatusChange{
			Status: decision.Status, Reason: decision.Reason, Code: decision.Code, ResumeAt: until,
			Alert: &db.Alert{
				Kind: db.AlertSessionStopped, Reason: decision.Reason, Code: decision.Code,
				Until: until.UTC().Format(time.RFC3339),
			},
		})

	case policy.Stop:
		s.close()
		if decision.Unpaired {
			s.forgetClient()
		}
		// An outdated client is fixed by a new version of this service, so the
		// next boot should try again. Everything else needs a person.
		s.setStatus(db.StatusChange{
			Status: decision.Status, Reason: decision.Reason, Code: decision.Code,
			AutoConnect: new(decision.Status == policy.ClientOutdated),
			Unlink:      decision.Unpaired,
			Alert: &db.Alert{
				Kind: db.AlertSessionStopped, Reason: decision.Reason, Code: decision.Code,
			},
		})
	}
}

// retryAfter closes a connection that ended, or that cannot be trusted, and
// plans the next one.
func (s *Session) retryAfter(client *whatsmeow.Client, decision policy.Decision) {
	if s.retryPending || s.openedAt.IsZero() {
		return // already handled: one drop can produce several events
	}
	if s.pairing != nil || client.Store.ID == nil {
		return // the pairing channel reports its own end
	}
	if !decision.Unknown && decision.Reason == "connection_lost" && client.IsConnected() {
		return // late news about a socket that was already replaced
	}
	s.close()
	s.reconnect(decision)
}

// reconnect schedules the next attempt, or stops when there is no point.
func (s *Session) reconnect(decision policy.Decision) {
	delay, verdict := s.governor.Next(decision.Unknown, time.Now())
	if verdict == policy.GiveUp {
		s.setStatus(db.StatusChange{
			Status: policy.NeedsOperator, Reason: decision.Reason, Code: decision.Code,
			AutoConnect: new(false),
			Alert: &db.Alert{
				Kind: db.AlertSessionStopped, Reason: decision.Reason, Code: decision.Code,
			},
		})
		return
	}

	s.log.Info("reconnecting", "in", delay, "reason", decision.Reason)
	s.schedule(delay)
	if verdict == policy.Cooldown {
		s.reportStorm(decision, delay)
		return
	}
	s.setStatus(db.StatusChange{Status: decision.Status, Reason: decision.Reason, Code: decision.Code})
}

func (s *Session) reportStorm(decision policy.Decision, wait time.Duration) {
	change := db.StatusChange{Status: decision.Status, Reason: "reconnect_storm", Code: decision.Code}
	if !s.stormReported {
		s.stormReported = true
		change.Alert = &db.Alert{
			Kind: db.AlertReconnectStorm, Reason: decision.Reason, Code: decision.Code,
			Until: time.Now().Add(wait).UTC().Format(time.RFC3339),
		}
	}
	s.setStatus(change)
}

// tick runs the watchdog and the slow checks.
func (s *Session) tick(now time.Time) {
	s.flushStatus()
	s.checkPhone(now)
	if s.openedAt.IsZero() || s.pairing != nil || s.retryPending {
		return
	}
	if !s.isOnline() {
		if now.Sub(s.openedAt) > loginTimeout {
			s.close()
			s.reconnect(policy.Decision{Status: policy.Connecting, Reason: "login_timeout"})
		}
		return
	}
	if !s.proven && now.Sub(s.upAt) >= s.deps.cfg.Limits.StableAfter {
		s.proven = true
		s.stormReported = false
		s.governor.Stable()
	}
	if silence := now.Sub(time.Unix(0, s.lastEvent.Load())); silence > s.deps.cfg.SilenceLimit {
		s.log.Warn("the socket is open but silent; recycling it", "silence", silence)
		s.close()
		s.reconnect(policy.Decision{Status: policy.Connecting, Reason: "silent"})
	}
}

func (s *Session) checkPhone(now time.Time) {
	seen := time.Unix(0, s.phoneSeen.Load())
	if !s.isOnline() || now.Sub(seen) < s.deps.cfg.PhoneInactiveAfter ||
		now.Sub(s.phoneAlertAt) < phoneAlertEvery {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), dbTimeout)
	defer cancel()
	if err := s.deps.db.RaiseAlert(ctx, s.id, db.Alert{Kind: db.AlertPhoneInactive}); err != nil {
		s.log.Error("could not raise the phone alert", "error", err)
		return
	}
	s.phoneAlertAt = now
}

// ---------------------------------------------------------------------------
// State, changed only by the supervisor
// ---------------------------------------------------------------------------

// close ends the socket and every pending attempt. It keeps the keys.
func (s *Session) close() {
	wasPairing := s.pairing != nil
	s.cancelRetry()
	s.setOnline(false)
	s.endPairing()
	s.justPaired = false
	if client := s.current(); client != nil {
		client.Disconnect()
		if wasPairing && client.Store.ID == nil {
			// A cancelled QR channel disconnects its client a moment later. If that
			// client were reused, it would take the next connection down.
			s.forgetClient()
		}
	}
	s.openedAt, s.upAt = time.Time{}, time.Time{}
}

func (s *Session) schedule(delay time.Duration) {
	s.retryPending = true
	s.retry.Reset(delay)
}

func (s *Session) cancelRetry() {
	s.retryPending = false
	s.retry.Stop()
}

func (s *Session) endPairing() {
	s.setQR("")
	if s.pairing != nil {
		s.pairing()
		s.pairing = nil
	}
}

func (s *Session) connectingReason() string {
	if s.status == policy.Connecting {
		return s.reason // keep why it dropped, not "I am retrying"
	}
	return "connecting"
}

// setStatus saves a transition. If the database is down it stays pending: the
// session must not die because its status could not be written.
func (s *Session) setStatus(change db.StatusChange) {
	if s.unsaved == nil && change.Status == s.status && change.Reason == s.reason && change.Alert == nil {
		return
	}
	if s.unsaved != nil {
		// Keep what the new transition does not say again.
		change.Unlink = change.Unlink || s.unsaved.Unlink
		if change.AutoConnect == nil {
			change.AutoConnect = s.unsaved.AutoConnect
		}
		if change.Alert == nil {
			change.Alert = s.unsaved.Alert
		}
	}
	if change.ResumeAt.IsZero() && time.Now().Before(s.bannedUntil) {
		change.ResumeAt = s.bannedUntil // a pause must not make a restart forget it
	}
	s.status, s.reason = change.Status, change.Reason
	s.unsaved = &change
	s.flushStatus()
}

func (s *Session) flushStatus() {
	if s.unsaved == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), dbTimeout)
	defer cancel()
	if err := s.deps.db.SetStatus(ctx, s.id, *s.unsaved); err != nil {
		s.log.Error("could not save the session status", "status", s.unsaved.Status, "error", err)
		return
	}
	s.unsaved = nil
}

func (s *Session) current() *whatsmeow.Client {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.client
}

func (s *Session) isOnline() bool { return s.Client() != nil }

func (s *Session) setOnline(online bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.online = online
}

func (s *Session) setQR(qr string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.qr = qr
}

// forgetClient drops the client. Its keys are gone, so the next start needs new
// ones.
func (s *Session) forgetClient() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.client, s.online = nil, false
}

// loadClient returns the client, creating it from the stored keys the first
// time, or with fresh keys when the device is not paired.
func (s *Session) loadClient(ctx context.Context) (*whatsmeow.Client, error) {
	if client := s.current(); client != nil {
		return client, nil
	}
	loadCtx, cancel := context.WithTimeout(ctx, dbTimeout)
	defer cancel()
	device, err := s.deps.db.FindDevice(loadCtx, s.id)
	if err != nil {
		return nil, err
	}
	keys := s.deps.keys.NewDevice()
	if device.WaJID != "" {
		jid, err := types.ParseJID(device.WaJID)
		if err != nil {
			return nil, fmt.Errorf("%w: %w", errInvalidJID, err)
		}
		stored, err := s.deps.keys.GetDevice(loadCtx, jid)
		if err != nil {
			return nil, fmt.Errorf("loading the keys: %w", err)
		}
		if stored == nil {
			// The process died while pairing, before the keys were saved.
			s.setStatus(db.StatusChange{
				Status: policy.LoggedOut, Reason: "keys_missing", AutoConnect: new(false), Unlink: true,
				Alert: &db.Alert{Kind: db.AlertSessionStopped, Reason: "keys_missing"},
			})
		} else {
			keys = stored
		}
	}

	client := whatsmeow.NewClient(keys, whatsmeowLogger(s.log))
	// This supervisor does both: whatsmeow retries a post-pairing 515 only once,
	// has no jitter, and resets its backoff on every login, even a flapping one.
	client.EnableAutoReconnect = false
	client.DisableLoginAutoReconnect = true
	// WhatsApp gets its ack only after our handler saved the message, and the
	// decrypted copy survives until then (a message decrypts only once). Together
	// they make a database outage a delay instead of a loss.
	client.SynchronousAck = true
	client.EnableDecryptedEventBuffer = true
	// whatsmeow's own retry store would keep sent messages in plain text.
	client.GetMessageForRetry = s.messageForRetry
	client.PrePairCallback = s.beforePair
	if device.SyncHistory {
		// Read only by a pairing: a login with stored keys sends no props.
		client.GetClientPayload = fullSyncPayload(keys)
	}
	client.SetWebsocketHTTPClient(newHTTPClient())
	client.SetMediaHTTPClient(newMediaHTTPClient())
	client.SetPreLoginHTTPClient(newHTTPClient())
	client.AddEventHandlerWithSuccessStatus(func(event any) bool {
		return s.onEvent(client, event)
	})

	s.mu.Lock()
	s.client = client
	s.mu.Unlock()
	return client, nil
}

// beforePair records the JID before whatsmeow saves the keys. In the other
// order, a crash in between would leave keys no device refers to: a session
// linked on the phone that nobody can use.
func (s *Session) beforePair(jid types.JID, _, _ string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), dbTimeout)
	defer cancel()
	if err := s.deps.db.LinkJID(ctx, s.id, jid.String()); err != nil {
		s.log.Error("refusing the pairing: could not save it", "error", err)
		return false
	}
	now := time.Now().UnixNano()
	s.phoneSeen.Store(now)
	s.phoneStored.Store(now)
	return true
}

func (s *Session) messageForRetry(_, _ types.JID, id types.MessageID) *waE2E.Message {
	ctx, cancel := context.WithTimeout(context.Background(), dbTimeout)
	defer cancel()
	stored, err := s.deps.db.FindOwnByWaID(ctx, s.id, id)
	if err != nil {
		if !errors.Is(err, db.ErrNotFound) {
			s.log.Error("could not load a message for a retry", "error", err)
		}
		return nil
	}
	message, err := wa.DecodeRaw(stored.Raw)
	if err != nil {
		// The error can quote the message.
		s.log.Error("could not read a message for a retry")
		return nil
	}
	return message
}

// newHTTPClient bounds the handshake: the default client has no limit on the
// response headers, so a black-holed connection would hang the supervisor.
func newHTTPClient() *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.TLSHandshakeTimeout = 15 * time.Second
	transport.ResponseHeaderTimeout = 30 * time.Second
	return &http.Client{Transport: transport}
}

// onEvent runs on whatsmeow's goroutines. Returning false withholds the ack, but
// WhatsApp delivers the event again only on a new connection. So a failure also
// asks for one: otherwise the message could take days to show up.
func (s *Session) onEvent(client *whatsmeow.Client, event any) bool {
	saved := s.dispatch(client, event)
	if !saved {
		s.notify(signal{client: client, decision: &policy.Decision{
			Status: policy.Connecting, Action: policy.Retry, Reason: "save_failed",
		}})
	}
	return saved
}

func (s *Session) dispatch(client *whatsmeow.Client, event any) bool {
	if decision, ok := policy.Classify(event, time.Now()); ok {
		s.notify(signal{client: client, decision: &decision})
		return true
	}
	switch e := event.(type) {
	case *events.KeepAliveTimeout, *events.KeepAliveRestored:
		return true // pings say nothing about deafness
	case *events.Connected:
		s.notify(signal{client: client, up: true})
		return true
	case *events.Message:
		s.alive()
		return s.onMessage(client, e)
	case *events.Receipt:
		s.alive()
		return s.onReceipt(e)
	case *events.HistorySync:
		return s.onHistory(client, e)
	case *events.NotifyAccountReachoutTimelock:
		return s.onTimelock(e)
	case *events.Picture:
		return s.onPicture(client, e)
	}
	s.alive()
	return true
}

func (s *Session) alive() { s.lastEvent.Store(time.Now().UnixNano()) }
