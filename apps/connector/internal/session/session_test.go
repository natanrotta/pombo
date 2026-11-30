package session

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/proto/waWeb"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"

	"pingo/connector/internal/db"
	"pingo/connector/internal/outbox"
	"pingo/connector/internal/policy"
	"pingo/connector/internal/wa"
)

type harness struct {
	*Session
	t    *testing.T
	conn *pgx.Conn
}

// newHarness builds a supervisor on a real database, with a paired client that
// never touches the network. The test plays the supervisor goroutine.
func newHarness(t *testing.T) *harness {
	t.Helper()
	databaseURL := os.Getenv("CONNECTOR_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("CONNECTOR_TEST_DATABASE_URL is not set")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	ctx := t.Context()
	database, err := db.Open(ctx, databaseURL)
	must(err)
	keys, err := db.OpenKeyStore(ctx, databaseURL, waLog.Noop)
	must(err)
	dsn, err := db.DSN(databaseURL, "")
	must(err)
	conn, err := pgx.Connect(ctx, dsn)
	must(err)

	accountID, deviceID := uuid.NewString(), uuid.NewString()
	_, err = conn.Exec(ctx, `INSERT INTO account (id, name, updated_at) VALUES ($1, 'session test', now())`, accountID)
	must(err)
	_, err = conn.Exec(ctx, `
		INSERT INTO device (id, account_id, name, signing_secret, updated_at) VALUES ($1, $2, 'test', 's', now())`, deviceID, accountID)
	must(err)
	_, err = conn.Exec(ctx, `
		INSERT INTO device_whatsapp (device_id, auto_connect, wa_jid)
		VALUES ($1, true, 'test:1@s.whatsapp.net')`, deviceID)
	must(err)
	t.Cleanup(func() {
		_, _ = conn.Exec(context.Background(), `DELETE FROM account WHERE id = $1`, accountID)
		_ = conn.Close(context.Background())
		_ = keys.Close()
		database.Close()
	})

	device, err := database.FindDevice(ctx, deviceID)
	must(err)
	s := newSession(device, deps{db: database, keys: keys, cfg: Config{
		Limits: policy.DefaultLimits(), SilenceLimit: time.Hour,
		PhoneInactiveAfter: 240 * time.Hour, OutreachPause: time.Hour,
	}}, slog.New(slog.DiscardHandler))

	store := keys.NewDevice()
	store.ID = &types.JID{User: "5511", Device: 1, Server: types.DefaultUserServer}
	store.LIDs = keys.LIDMap
	s.client = whatsmeow.NewClient(store, waLog.Noop)
	return &harness{Session: s, t: t, conn: conn}
}

func (h *harness) up() {
	h.cancelRetry()
	h.online = true
	h.openedAt, h.upAt = time.Now(), time.Now()
	h.alive()
	h.setStatus(db.StatusChange{Status: policy.Connected})
}

func (h *harness) feed(event any) {
	h.t.Helper()
	decision, ok := policy.Classify(event, time.Now())
	if !ok {
		h.t.Fatalf("%T has no decision", event)
	}
	h.handle(h.t.Context(), signal{client: h.client, decision: &decision})
}

func (h *harness) row() (status, reason string, auto, linked bool) {
	h.t.Helper()
	err := h.conn.QueryRow(h.t.Context(), `
		SELECT status::text, COALESCE(status_reason, ''), auto_connect, wa_jid IS NOT NULL
		FROM device_whatsapp WHERE device_id = $1`, h.id).Scan(&status, &reason, &auto, &linked)
	if err != nil {
		h.t.Fatal(err)
	}
	return
}

func (h *harness) alerts() (count int) {
	h.t.Helper()
	err := h.conn.QueryRow(h.t.Context(), `
		SELECT count(*) FROM device_event WHERE device_id = $1 AND type = 'device.alert'`, h.id).Scan(&count)
	if err != nil {
		h.t.Fatal(err)
	}
	return
}

func TestOneDropSchedulesOneReconnect(t *testing.T) {
	h := newHarness(t)
	h.up()
	// A stream error usually comes with its Disconnected.
	h.feed(&events.StreamError{Code: "500"})
	h.feed(&events.Disconnected{})
	h.feed(&events.Disconnected{})

	status, reason, auto, _ := h.row()
	if status != "CONNECTING" || reason != "stream_error" || !auto {
		t.Errorf("got %s/%s, auto=%v", status, reason, auto)
	}
	if !h.retryPending || h.isOnline() {
		t.Error("the session is not waiting to reconnect")
	}
	if delay, _ := h.governor.Next(false, time.Now()); delay > 4*time.Second {
		t.Errorf("one drop counted as several: the next delay is %s", delay)
	}
}

func TestTerminalEventsNeverReconnect(t *testing.T) {
	for _, tc := range []struct {
		name         string
		event        any
		status       string
		auto, linked bool
	}{
		{"replaced keeps its keys", &events.StreamReplaced{}, "REPLACED", false, true},
		{"outdated is retried by the next boot", &events.ClientOutdated{}, "CLIENT_OUTDATED", true, true},
		{"logged out", &events.LoggedOut{Reason: events.ConnectFailureLoggedOut}, "LOGGED_OUT", false, false},
		{"banned", &events.LoggedOut{Reason: events.ConnectFailureUnknownLogout}, "BANNED", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness(t)
			h.up()
			h.feed(tc.event)
			status, _, auto, linked := h.row()
			if status != tc.status || auto != tc.auto || linked != tc.linked {
				t.Errorf("got %s, auto=%v, linked=%v", status, auto, linked)
			}
			if h.retryPending || h.isOnline() {
				t.Error("it would reconnect by itself")
			}
			if n := h.alerts(); n != 1 {
				t.Errorf("%d alerts", n)
			}
		})
	}
}

func TestATemporaryBanWaitsAndRefusesAManualConnect(t *testing.T) {
	h := newHarness(t)
	h.up()
	h.feed(&events.TemporaryBan{Code: 101, Expire: time.Hour})
	if status, _, auto, _ := h.row(); status != "TEMP_BANNED" || !auto || !h.retryPending {
		t.Errorf("got %s, auto=%v, pending=%v", status, auto, h.retryPending)
	}

	ctx, stop := context.WithCancel(t.Context())
	go h.run(ctx, nil)
	if err := h.Connect(t.Context()); !errors.Is(err, ErrTempBanned) {
		t.Errorf("connected during the ban: %v", err)
	}
	stop()
	<-h.done
	if status, _, _, _ := h.row(); status != "TEMP_BANNED" {
		t.Errorf("stopping the service lost the ban: %s", status)
	}
}

func TestRepeatedUnknownFailuresEndWithAPerson(t *testing.T) {
	h := newHarness(t)
	for range policy.DefaultLimits().MaxUnknown {
		h.up()
		h.feed(&events.ConnectFailure{Reason: 409})
	}
	status, _, auto, linked := h.row()
	if status != "NEEDS_OPERATOR" || auto || !linked || h.retryPending {
		t.Errorf("got %s, auto=%v, linked=%v, pending=%v", status, auto, linked, h.retryPending)
	}
}

func TestAReconnectStormAlertsOnce(t *testing.T) {
	h := newHarness(t)
	for range policy.DefaultLimits().StormMax {
		h.governor.Opened(time.Now())
	}
	for range 3 {
		h.up()
		h.feed(&events.Disconnected{})
	}
	if _, reason, _, _ := h.row(); reason != "reconnect_storm" || h.alerts() != 1 {
		t.Errorf("reason %s, %d alerts", reason, h.alerts())
	}
}

func TestTheWatchdogRecyclesADeafSocket(t *testing.T) {
	h := newHarness(t)
	h.up()
	h.tick(time.Now().Add(50 * time.Minute))
	if h.retryPending || !h.proven {
		t.Fatalf("a quiet hour is normal (pending=%v, proven=%v)", h.retryPending, h.proven)
	}
	h.tick(time.Now().Add(2 * time.Hour))
	if _, reason, _, _ := h.row(); reason != "silent" || !h.retryPending {
		t.Errorf("reason %s, pending=%v", reason, h.retryPending)
	}
}

func TestTheWatchdogRecyclesALoginThatHangs(t *testing.T) {
	h := newHarness(t)
	h.openedAt = time.Now()
	h.tick(time.Now().Add(loginTimeout + time.Second))
	if _, reason, _, _ := h.row(); reason != "login_timeout" || !h.retryPending {
		t.Errorf("reason %s, pending=%v", reason, h.retryPending)
	}
}

func TestNewsFromAnotherConnectionIsIgnored(t *testing.T) {
	h := newHarness(t)
	h.up()
	replaced, _ := policy.Classify(&events.StreamReplaced{}, time.Now())
	h.handle(t.Context(), signal{client: &whatsmeow.Client{}, decision: &replaced})
	if status, _, _, _ := h.row(); status != "CONNECTED" {
		t.Errorf("an old client changed the status to %s", status)
	}

	// A login reported by a connection that is already closed.
	h.close()
	h.handle(t.Context(), signal{client: h.client, up: true})
	if h.isOnline() {
		t.Error("a closed session was marked as ready to send")
	}
}

func TestAnInactivePhoneAlertsOncePerDay(t *testing.T) {
	h := newHarness(t)
	h.up()
	h.phoneSeen.Store(time.Now().Add(-11 * 24 * time.Hour).UnixNano())
	now := time.Now()
	h.checkPhone(now)
	h.checkPhone(now.Add(time.Hour))
	if n := h.alerts(); n != 1 {
		t.Errorf("%d alerts on the first day", n)
	}
	h.checkPhone(now.Add(25 * time.Hour))
	if n := h.alerts(); n != 2 {
		t.Errorf("%d alerts after a day", n)
	}
}

func textFrom(id string, info types.MessageSource) *events.Message {
	return &events.Message{
		Info:    types.MessageInfo{MessageSource: info, ID: id, PushName: "Ana", Timestamp: time.Now()},
		Message: &waE2E.Message{Conversation: new("segredo")},
	}
}

func TestAMessageIsStoredInClearAndAcknowledgedOnlyThen(t *testing.T) {
	h := newHarness(t)
	ana := types.NewJID("99", types.HiddenUserServer)
	message := textFrom("WA1", types.MessageSource{
		Chat: ana, Sender: ana, SenderAlt: types.NewJID("5511888", types.DefaultUserServer),
	})
	if !h.onEvent(h.client, message) {
		t.Fatal("the message was not acknowledged")
	}
	var content, raw, phone string
	err := h.conn.QueryRow(t.Context(), `
		SELECT m.content, m.raw, c.phone FROM message m
		JOIN chat c ON c.id = m.chat_id
		WHERE m.device_id = $1`, h.id).Scan(&content, &raw, &phone)
	if err != nil || phone != "5511888" {
		t.Fatalf("phone %q, %v", phone, err)
	}
	if content != `{"text":"segredo"}` {
		t.Errorf("content: %s", content)
	}
	if message, err := wa.DecodeRaw(raw); err != nil || message.GetConversation() != "segredo" || raw[0] != '{' {
		t.Errorf("raw: %s, %v", raw, err)
	}

	h.deps.db.Close()
	h.openedAt = time.Now()
	if h.onEvent(h.client, textFrom("WA2", message.Info.MessageSource)) {
		t.Error("WhatsApp was told that a lost message had been stored")
	}
	// It comes back only on a new connection, so there must be one.
	select {
	case sig := <-h.signals:
		h.handle(t.Context(), sig)
	default:
		t.Fatal("nothing asked for a new connection")
	}
	if !h.retryPending || h.isOnline() || h.reason != "save_failed" {
		t.Errorf("pending=%v, online=%v, reason=%s", h.retryPending, h.isOnline(), h.reason)
	}
	// And no new connection while the database is down.
	h.cancelRetry()
	h.resume(t.Context())
	if !h.retryPending || !h.openedAt.IsZero() {
		t.Error("it connected without a database to save to")
	}
}

func TestTheReconnectionOfAPairingIsNotObeyedAtOtherTimes(t *testing.T) {
	h := newHarness(t)
	for range policy.DefaultLimits().MaxUnknown {
		h.up()
		h.feed(&events.ManualLoginReconnect{})
		if !h.openedAt.IsZero() {
			t.Fatal("it reconnected at once")
		}
	}
	if status, _, _, linked := h.row(); status != "NEEDS_OPERATOR" || !linked {
		t.Errorf("got %s, linked=%v: the loop has no end", status, linked)
	}
}

func TestAPauseDoesNotForgetATemporaryBan(t *testing.T) {
	h := newHarness(t)
	h.up()
	h.feed(&events.TemporaryBan{Expire: time.Hour})
	h.close()
	h.setStatus(db.StatusChange{Status: policy.Disconnected, Reason: "paused", AutoConnect: new(false)})
	device, err := h.deps.db.FindDevice(t.Context(), h.id)
	if err != nil || time.Until(device.ResumeAt) < 50*time.Minute {
		t.Errorf("the ban ends at %v, %v", device.ResumeAt, err)
	}
}

func TestResumeNeverStartsASecondSupervisor(t *testing.T) {
	h := newHarness(t)
	m := NewManager(h.deps.db, h.deps.keys, h.deps.cfg, outbox.Pace{}, h.log)
	defer m.Stop(t.Context())
	first, err := m.Get(t.Context(), h.id)
	if err != nil {
		t.Fatal(err)
	}
	if err := m.Resume(t.Context()); err != nil {
		t.Fatal(err)
	}
	if again, _ := m.Get(t.Context(), h.id); again != first {
		t.Error("two supervisors share the same keys")
	}
}

func TestStatusUpdatesAndProtocolTrafficAreAcknowledgedAndIgnored(t *testing.T) {
	h := newHarness(t)
	sender := types.NewJID("99", types.HiddenUserServer)
	revoke := textFrom("R", types.MessageSource{Chat: sender, Sender: sender})
	revoke.Message = &waE2E.Message{ProtocolMessage: &waE2E.ProtocolMessage{}}
	story := textFrom("S", types.MessageSource{Chat: types.StatusBroadcastJID, Sender: sender})
	for _, event := range []*events.Message{revoke, story} {
		if !h.onEvent(h.client, event) {
			t.Error("it would be redelivered forever")
		}
	}
	var count int
	if err := h.conn.QueryRow(t.Context(), `SELECT count(*) FROM message WHERE device_id = $1`, h.id).Scan(&count); err != nil || count != 0 {
		t.Errorf("%d messages, %v", count, err)
	}
}

func TestOnlyTheMainPhoneCountsAsActivity(t *testing.T) {
	h := newHarness(t)
	old := time.Now().Add(-5 * 24 * time.Hour)
	h.phoneSeen.Store(old.UnixNano())
	h.phoneStored.Store(old.UnixNano())
	receipt := func(device uint16) *events.Receipt {
		return &events.Receipt{
			MessageSource: types.MessageSource{
				IsFromMe: true, Sender: types.JID{User: "5511", Device: device, Server: types.DefaultUserServer},
			},
			Timestamp: time.Now(), Type: types.ReceiptTypeSender,
		}
	}
	h.onEvent(h.client, receipt(4))
	if h.phoneSeen.Load() != old.UnixNano() {
		t.Error("another companion counted as the phone")
	}
	h.onEvent(h.client, receipt(0))
	if h.phoneSeen.Load() == old.UnixNano() {
		t.Error("the phone was not noticed")
	}
}

func TestLastActivityIgnoresNoticesAndOwnMessages(t *testing.T) {
	message := func(at uint64, fromMe bool, content *waE2E.Message) *waWeb.WebMessageInfo {
		return &waWeb.WebMessageInfo{
			Key: &waCommon.MessageKey{FromMe: &fromMe}, MessageTimestamp: &at, Message: content,
		}
	}
	text := &waE2E.Message{Conversation: new("oi")}

	last, inbound := lastActivity([]*waWeb.WebMessageInfo{
		message(300, false, nil), message(200, true, text), message(100, false, text), nil,
	})
	if last.Unix() != 200 || inbound.Unix() != 100 {
		t.Errorf("last %d, inbound %d", last.Unix(), inbound.Unix())
	}
	if _, inbound := lastActivity([]*waWeb.WebMessageInfo{message(200, true, text)}); !inbound.IsZero() {
		t.Error("a chat where only we wrote counts as known")
	}
}

func TestAProcessThatKeepsRestartingStopsLoggingIn(t *testing.T) {
	h := newHarness(t)
	limits := policy.DefaultLimits()
	for range limits.StormMax {
		h.setStatus(db.StatusChange{Status: policy.Connecting})
		h.setStatus(db.StatusChange{Status: policy.Connected})
	}
	boot := func() *Session {
		devices, err := h.deps.db.DevicesToResume(t.Context(), time.Now().Add(-limits.StormWindow))
		if err != nil {
			t.Fatal(err)
		}
		for _, device := range devices {
			if device.ID == h.id {
				s := newSession(device, h.deps, slog.New(slog.DiscardHandler))
				s.scheduleBoot(time.Second, time.Now())
				return s
			}
		}
		t.Fatal("the device would not be resumed")
		return nil
	}

	boot()
	boot() // the alert is not repeated

	status, reason, auto, _ := h.row()
	if status != "CONNECTING" || reason != "reconnect_storm" || !auto {
		t.Fatalf("got %s, %s, auto %v", status, reason, auto)
	}
	if alerts := h.alerts(); alerts != 1 {
		t.Fatalf("got %d alerts", alerts)
	}
}

func TestARetryReadsBothFormsOfTheRawMessage(t *testing.T) {
	h := newHarness(t)
	ana := types.NewJID("99", types.HiddenUserServer)
	sent := textFrom("WA1", types.MessageSource{Chat: ana, Sender: ana, IsFromMe: true})
	if !h.onEvent(h.client, sent) {
		t.Fatal("the message was not saved")
	}
	retry := func() *waE2E.Message { return h.messageForRetry(ana, ana, "WA1") }
	if got := retry(); got.GetConversation() != "segredo" {
		t.Fatalf("got %v", got)
	}
	for raw, want := range map[string]string{"pb:CgJvaQ==": "oi", "v1.AAAA": ""} {
		if _, err := h.conn.Exec(t.Context(), `UPDATE message SET raw = $2 WHERE device_id = $1`, h.id, raw); err != nil {
			t.Fatal(err)
		}
		if got := retry(); got.GetConversation() != want || (want == "") != (got == nil) {
			t.Errorf("%s: %v", raw, got)
		}
	}
}
