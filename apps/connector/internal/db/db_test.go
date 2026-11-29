package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"pingo/connector/internal/policy"
)

// The integration tests need a database with the API's migrations applied. It
// must be disposable: they create and delete their own account.
func testDB(t *testing.T) (*DB, string) {
	t.Helper()
	databaseURL := os.Getenv("CONNECTOR_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("CONNECTOR_TEST_DATABASE_URL is not set")
	}
	ctx := t.Context()
	database, err := Open(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	accountID, deviceID := uuid.NewString(), uuid.NewString()
	exec(t, database, `INSERT INTO account (id, name, updated_at) VALUES ($1, 'connector test', now())`, accountID)
	exec(t, database, `INSERT INTO device (id, account_id, name, updated_at) VALUES ($1, $2, 'test', now())`, deviceID, accountID)
	t.Cleanup(func() {
		_, _ = database.pool.Exec(context.Background(), `DELETE FROM account WHERE id = $1`, accountID)
		database.Close()
	})
	return database, deviceID
}

func exec(t *testing.T, d *DB, sql string, args ...any) {
	t.Helper()
	if _, err := d.pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatal(err)
	}
}

func one[T any](t *testing.T, d *DB, sql string, args ...any) T {
	t.Helper()
	var value T
	if err := d.pool.QueryRow(context.Background(), sql, args...).Scan(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

func inbound(waID, chatJID, phone string) Message {
	return Message{
		Chat: Chat{JID: chatJID, Phone: phone, Name: "Ana"}, WaID: waID, SenderJID: chatJID,
		Type: "text", Content: "v1.x", Raw: "v1.y", SentAt: time.Now(),
	}
}

func enqueue(t *testing.T, d *DB, deviceID, toJID string, firstContact bool, age time.Duration) string {
	t.Helper()
	id := uuid.NewString()
	exec(t, d, `
		INSERT INTO outbox_message (id, device_id, idempotency_key, request_hash, to_jid, type,
			content_encrypted, is_first_contact, expires_at, created_at, updated_at)
		VALUES ($1, $2, $1, 'h', $3, 'text', 'v1.x', $4, now() + interval '1 hour',
			now() - make_interval(secs => $5), now())`,
		id, deviceID, toJID, firstContact, age.Seconds())
	return id
}

func status(t *testing.T, d *DB, id string) string {
	t.Helper()
	return one[string](t, d, `SELECT status::text FROM outbox_message WHERE id = $1`, id)
}

func TestDSNDropsPrismaParametersAndRunsInUTC(t *testing.T) {
	got, err := DSN("postgresql://u:p@h:5432/db?schema=app&connection_limit=5&sslmode=disable", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"search_path=app", "timezone=UTC", "sslmode=disable"} {
		if !strings.Contains(got, want) {
			t.Errorf("%q is missing %q", got, want)
		}
	}
	for _, unwanted := range []string{"schema=", "connection_limit"} {
		if strings.Contains(got, unwanted) {
			t.Errorf("%q still has %q", got, unwanted)
		}
	}
	if keys, _ := DSN("postgres://h/db?schema=public", KeySchema); !strings.Contains(keys, "search_path=whatsmeow") {
		t.Errorf("the key store would share the API's schema: %q", keys)
	}
	if _, err := DSN("mysql://u:secret@h/db", ""); err == nil || strings.Contains(err.Error(), "secret") {
		t.Errorf("bad URL: %v", err)
	}
}

func TestOnlyOneInstanceHoldsTheLock(t *testing.T) {
	testDB(t)
	databaseURL := os.Getenv("CONNECTOR_TEST_DATABASE_URL")
	first, err := AcquireLock(t.Context(), databaseURL, 0)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := AcquireLock(t.Context(), databaseURL, 0); !errors.Is(err, ErrLocked) {
		t.Fatalf("a second instance got in: %v", err)
	}
	first.Release(t.Context())
	second, err := AcquireLock(t.Context(), databaseURL, 0)
	if err != nil {
		t.Fatalf("the released lock was not free: %v", err)
	}

	// A new instance waits for the old one to leave, and no longer than asked.
	go func() {
		time.Sleep(500 * time.Millisecond)
		second.Release(context.Background())
	}()
	third, err := AcquireLock(t.Context(), databaseURL, 10*time.Second)
	if err != nil {
		t.Fatalf("it did not wait: %v", err)
	}
	third.Release(t.Context())
}

func TestABadNameDoesNotCostTheMessage(t *testing.T) {
	d, deviceID := testDB(t)
	err := d.SaveMessage(t.Context(), deviceID, Message{
		Chat: Chat{JID: "ana@lid", Name: "An\x00a\xff"}, WaID: "WA-NAME", SenderJID: "ana@lid",
		SenderName: "An\x00a\xff", Type: "text", Content: "v1.x", Raw: "v1.x", SentAt: time.Now(),
	})
	if err != nil {
		t.Fatal(err)
	}
	var sender, chat string
	err = d.pool.QueryRow(t.Context(), `
		SELECT m.sender_name, c.name FROM message m
		JOIN chat c ON c.device_id = m.device_id AND c.jid = m.chat_jid
		WHERE m.device_id = $1`, deviceID).Scan(&sender, &chat)
	if err != nil || sender != "Ana" || chat != "Ana" {
		t.Errorf("got %q and %q, %v", sender, chat, err)
	}
}

func TestOnlyRefusedDataIsPermanent(t *testing.T) {
	for code, want := range map[string]bool{"22021": true, "23505": true, "57P01": false, "40001": false} {
		if IsPermanent(fmt.Errorf("saving: %w", &pgconn.PgError{Code: code})) != want {
			t.Errorf("%s: want %v", code, want)
		}
	}
	if IsPermanent(errors.New("connection refused")) || IsPermanent(nil) {
		t.Error("an outage is not permanent")
	}
}

func TestADeadlockIsTriedAgain(t *testing.T) {
	d, deviceID := testDB(t)
	for _, jid := range []string{"a@lid", "b@lid"} {
		exec(t, d, `INSERT INTO chat (device_id, jid, updated_at) VALUES ($1, $2, now())`, deviceID, jid)
	}
	var runs atomic.Int32
	var holding sync.WaitGroup // each one holds its first chat, then wants the other's
	holding.Add(2)
	update := func(first, second string) error {
		retry := false
		return d.inTx(t.Context(), func(tx pgx.Tx) error {
			runs.Add(1)
			rename := func(jid string) error {
				_, err := tx.Exec(t.Context(), `UPDATE chat SET name = 'x' WHERE device_id = $1 AND jid = $2`, deviceID, jid)
				return err
			}
			if err := rename(first); err != nil {
				return err
			}
			if !retry {
				retry = true
				holding.Done()
				holding.Wait()
			}
			return rename(second)
		})
	}

	results := make(chan error, 2)
	go func() { results <- update("a@lid", "b@lid") }()
	go func() { results <- update("b@lid", "a@lid") }()
	for range 2 {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	if n := runs.Load(); n != 3 {
		t.Errorf("%d runs, want the two and one retry", n)
	}
}

func TestARedeliveredMessageIsStoredOnceWithOneEvent(t *testing.T) {
	d, deviceID := testDB(t)
	for range 3 {
		if err := d.SaveMessage(t.Context(), deviceID, inbound("WA1", "1@lid", "5511")); err != nil {
			t.Fatal(err)
		}
	}
	if n := one[int](t, d, `SELECT count(*) FROM message WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d messages", n)
	}
	if n := one[int](t, d, `SELECT count(*) FROM device_event WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d events", n)
	}
}

func TestEventsAreGaplessAndCommitInOrder(t *testing.T) {
	d, deviceID := testDB(t)
	const writers, each = 8, 25

	// A reader following the log by cursor, as the API does. If a smaller seq
	// could commit after a bigger one, it would be skipped.
	readCtx, stopReading := context.WithCancel(t.Context())
	seen := make(chan []int, 1)
	go func() {
		var got []int
		cursor := 0
		read := func(ctx context.Context) {
			rows, err := d.pool.Query(ctx,
				`SELECT seq FROM device_event WHERE device_id = $1 AND seq > $2 ORDER BY seq`, deviceID, cursor)
			if err != nil {
				return
			}
			for rows.Next() {
				if rows.Scan(&cursor) == nil {
					got = append(got, cursor)
				}
			}
		}
		for readCtx.Err() == nil {
			read(readCtx)
		}
		read(context.Background())
		seen <- got
	}()

	var group sync.WaitGroup
	for w := range writers {
		group.Go(func() {
			for i := range each {
				waID := fmt.Sprintf("W%d-%d", w, i)
				if err := d.SaveMessage(t.Context(), deviceID, inbound(waID, fmt.Sprintf("%d@lid", w), "")); err != nil {
					t.Error(err)
				}
			}
		})
	}
	group.Wait()
	stopReading()

	got := <-seen
	if len(got) != writers*each {
		t.Fatalf("the reader saw %d of %d events", len(got), writers*each)
	}
	for i, seq := range got {
		if seq != i+1 {
			t.Fatalf("position %d has seq %d", i, seq)
		}
	}
}

func TestADeletedDeviceIsNotAnError(t *testing.T) {
	d, _ := testDB(t)
	gone := uuid.NewString()
	if err := d.SaveMessage(t.Context(), gone, inbound("WA1", "1@lid", "")); err != nil {
		t.Errorf("SaveMessage: %v", err)
	}
	if err := d.SetStatus(t.Context(), gone, StatusChange{Status: policy.Connected}); err != nil {
		t.Errorf("SetStatus: %v", err)
	}
	if err := d.LinkJID(t.Context(), gone, "1:2@s.whatsapp.net"); !errors.Is(err, ErrNotFound) {
		t.Errorf("pairing onto a deleted device was accepted: %v", err)
	}
}

func TestAPhoneChatMergesIntoItsLID(t *testing.T) {
	d, deviceID := testDB(t)
	if err := d.SaveMessage(t.Context(), deviceID, inbound("OLD", "5511@s.whatsapp.net", "5511")); err != nil {
		t.Fatal(err)
	}
	pending := enqueue(t, d, deviceID, "5511@s.whatsapp.net", false, 0)

	// We write first on the LID: the old inbound date must survive the merge.
	reply := inbound("NEW", "99@lid", "5511")
	reply.FromMe = true
	if err := d.SaveMessage(t.Context(), deviceID, reply); err != nil {
		t.Fatal(err)
	}

	if n := one[int](t, d, `SELECT count(*) FROM chat WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d chats for one person", n)
	}
	if !one[bool](t, d, `SELECT last_inbound_at IS NOT NULL FROM chat WHERE device_id = $1 AND jid = '99@lid'`, deviceID) {
		t.Error("the merge forgot that the person had written")
	}
	if n := one[int](t, d, `SELECT count(*) FROM message WHERE device_id = $1 AND chat_jid = '99@lid'`, deviceID); n != 2 {
		t.Errorf("%d messages moved", n)
	}
	if jid := one[string](t, d, `SELECT to_jid FROM outbox_message WHERE id = $1`, pending); jid != "99@lid" {
		t.Errorf("the queued send stayed at %s", jid)
	}
}

// A trigger of the API's migrations keeps the copy. This pins what it must do
// with each thing the connector writes.
func TestTheChatKeepsACopyOfItsNewestMessage(t *testing.T) {
	d, deviceID := testDB(t)
	start := time.Now()
	save := func(waID, jid, phone string, fromMe bool, after time.Duration) {
		t.Helper()
		message := inbound(waID, jid, phone)
		message.FromMe, message.SentAt = fromMe, start.Add(after)
		if err := d.SaveMessage(t.Context(), deviceID, message); err != nil {
			t.Fatal(err)
		}
	}
	expect := func(jid, want string) {
		t.Helper()
		got := one[string](t, d, `
			SELECT COALESCE(m.wa_message_id, '-') || ' ' || COALESCE(c.last_message_status::text, '-')
			FROM chat c LEFT JOIN message m ON m.id = c.last_message_id
				AND (m.type, m.from_me, m.content_encrypted, m.sent_at) =
					(c.last_message_type, c.last_message_from_me, c.last_message_content_encrypted, c.last_message_sent_at)
			WHERE c.device_id = $1 AND c.jid = $2`, deviceID, jid)
		if got != want {
			t.Errorf("%s keeps %q, want %q", jid, got, want)
		}
	}
	receipt := func(waID, status string) {
		t.Helper()
		if err := d.ApplyReceipt(t.Context(), deviceID, []string{waID}, status); err != nil {
			t.Fatal(err)
		}
	}

	save("OURS", "5511@s.whatsapp.net", "5511", true, time.Second)
	save("LATE", "5511@s.whatsapp.net", "5511", false, 0)
	expect("5511@s.whatsapp.net", "OURS SERVER_ACK")
	receipt("OURS", OutboxRead)
	expect("5511@s.whatsapp.net", "OURS READ")

	// The chat moves to its LID. The newest message may be on either side.
	save("OLDER", "99@lid", "5511", false, -time.Minute)
	expect("99@lid", "OURS READ")
	save("NEWEST", "99@lid", "5511", false, time.Minute)
	expect("99@lid", "NEWEST -")
	receipt("OURS", OutboxRead) // not the newest any more
	expect("99@lid", "NEWEST -")
}

func TestSeededChatsOnlyCountAsKnownWhenThePersonWrote(t *testing.T) {
	d, deviceID := testDB(t)
	wrote := time.Now().Add(-48 * time.Hour)
	err := d.SeedChats(t.Context(), deviceID, []KnownChat{
		{Chat: Chat{JID: "1@lid"}, LastMessageAt: time.Now(), LastInboundAt: wrote},
		{Chat: Chat{JID: "2@lid"}, LastMessageAt: time.Now()},
	})
	if err != nil {
		t.Fatal(err)
	}
	const known = `SELECT last_inbound_at IS NOT NULL FROM chat WHERE device_id = $1 AND jid = $2`
	if !one[bool](t, d, known, deviceID, "1@lid") || one[bool](t, d, known, deviceID, "2@lid") {
		t.Error("the history seeded the wrong chats as known")
	}
}

func TestClaimKeepsEachChatInOrder(t *testing.T) {
	d, deviceID := testDB(t)
	a1 := enqueue(t, d, deviceID, "a@lid", false, 30*time.Second)
	a2 := enqueue(t, d, deviceID, "a@lid", false, 20*time.Second)
	b1 := enqueue(t, d, deviceID, "b@lid", false, 10*time.Second)

	claim := func() *OutboxItem {
		item, err := d.ClaimNext(t.Context(), deviceID, "WA-"+uuid.NewString())
		if err != nil {
			t.Fatal(err)
		}
		return item
	}
	if item := claim(); item == nil || item.ID != a1 || item.WaID == "" || item.Attempts != 1 {
		t.Fatalf("first claim: %+v", item)
	}
	// a1 is in flight: its chat waits, the other chat does not.
	if item := claim(); item == nil || item.ID != b1 {
		t.Fatalf("second claim: %+v", item)
	}
	if item := claim(); item != nil {
		t.Fatalf("claimed %+v while a1 was in flight", item)
	}
	// A rescheduled head still holds its own chat back.
	if err := d.Reschedule(t.Context(), a1, time.Now().Add(time.Hour), "network"); err != nil {
		t.Fatal(err)
	}
	if item := claim(); item != nil {
		t.Fatalf("%s overtook %s", item.ID, a1)
	}
	if err := d.Reschedule(t.Context(), a1, time.Now(), "network"); err != nil {
		t.Fatal(err)
	}
	exec(t, d, `UPDATE outbox_message SET status = 'FAILED' WHERE id = $1`, a1)
	if item := claim(); item == nil || item.ID != a2 {
		t.Fatalf("the chat did not move on: %+v", item)
	}
}

func TestARetryKeepsItsWhatsAppID(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	first, _ := d.ClaimNext(t.Context(), deviceID, "FIRST")
	if err := d.Reschedule(t.Context(), id, time.Now().Add(-time.Second), "network"); err != nil {
		t.Fatal(err)
	}
	second, err := d.ClaimNext(t.Context(), deviceID, "SECOND")
	if err != nil || first == nil || second == nil || second.WaID != "FIRST" || second.Attempts != 2 {
		t.Fatalf("first %+v, second %+v, %v", first, second, err)
	}
}

func TestAnOutreachPauseHoldsOnlyFirstContacts(t *testing.T) {
	d, deviceID := testDB(t)
	enqueue(t, d, deviceID, "stranger@lid", true, 10*time.Second)
	known := enqueue(t, d, deviceID, "known@lid", false, 0)
	until := time.Now().Add(time.Hour)
	// The second refusal extends the pause and the third would shorten it.
	for _, end := range []time.Time{until, until.Add(time.Hour), until.Add(-30 * time.Minute)} {
		if err := d.PauseOutreach(t.Context(), deviceID, end, "reachout_timelock", 463); err != nil {
			t.Fatal(err)
		}
	}
	if !one[bool](t, d, `SELECT outreach_paused_until > now() + interval '110 minutes' FROM device WHERE id = $1`, deviceID) {
		t.Error("the pause was shortened")
	}
	if n := one[int](t, d, `SELECT count(*) FROM device_event WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d alerts for one pause", n)
	}

	if item, err := d.ClaimNext(t.Context(), deviceID, "W1"); err != nil || item == nil || item.ID != known {
		t.Fatalf("claimed %+v, %v", item, err)
	}
	if item, _ := d.ClaimNext(t.Context(), deviceID, "W2"); item != nil {
		t.Fatalf("a first contact left during the pause: %+v", item)
	}
	if err := d.ResumeOutreach(t.Context(), deviceID); err != nil {
		t.Fatal(err)
	}
	if item, _ := d.ClaimNext(t.Context(), deviceID, "W3"); item == nil {
		t.Fatal("the first contact stayed held after the pause")
	}
}

func TestAnInterruptedSendIsUncertainUntilAReceiptSettlesIt(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	if _, err := d.ClaimNext(t.Context(), deviceID, "WA-LOST"); err != nil {
		t.Fatal(err)
	}
	if err := d.RecoverInterrupted(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := status(t, d, id); got != OutboxUncertain {
		t.Fatalf("after the crash: %s", got)
	}
	if item, _ := d.ClaimNext(t.Context(), deviceID, "WA-2"); item != nil {
		t.Fatalf("an uncertain message was sent again: %+v", item)
	}
	if err := d.ApplyReceipt(t.Context(), deviceID, []string{"WA-LOST"}, OutboxDelivered); err != nil {
		t.Fatal(err)
	}
	if got := status(t, d, id); got != OutboxDelivered {
		t.Fatalf("after the receipt: %s", got)
	}
}

func messageStatusOf(t *testing.T, d *DB, deviceID, waID string) string {
	t.Helper()
	return one[string](t, d, `
		SELECT COALESCE(status::text, '') FROM message
		WHERE device_id = $1 AND wa_message_id = $2`, deviceID, waID)
}

func TestWhatWasTypedOnThePhoneAlsoHasAStatus(t *testing.T) {
	d, deviceID := testDB(t)
	typed := inbound("TYPED", "a@lid", "")
	typed.FromMe = true
	for _, message := range []Message{typed, inbound("RECEIVED", "a@lid", "")} {
		if err := d.SaveMessage(t.Context(), deviceID, message); err != nil {
			t.Fatal(err)
		}
	}
	if got := messageStatusOf(t, d, deviceID, "TYPED"); got != "SERVER_ACK" {
		t.Fatalf("before any receipt: %q", got)
	}

	// It only moves forward, and never on a message somebody else wrote.
	for _, step := range []struct{ receipt, want string }{
		{OutboxDelivered, OutboxDelivered}, {OutboxRead, OutboxRead}, {OutboxDelivered, OutboxRead},
	} {
		ids := []string{"TYPED", "RECEIVED"}
		if err := d.ApplyReceipt(t.Context(), deviceID, ids, step.receipt); err != nil {
			t.Fatal(err)
		}
		if got := messageStatusOf(t, d, deviceID, "TYPED"); got != step.want {
			t.Fatalf("after %s: %q", step.receipt, got)
		}
	}
	if got := messageStatusOf(t, d, deviceID, "RECEIVED"); got != "" {
		t.Errorf("a received message got %q", got)
	}
}

func TestReceiptsOnlyMoveForward(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	item, err := d.ClaimNext(t.Context(), deviceID, "WA1")
	if err != nil || item == nil {
		t.Fatal(err)
	}
	// The read receipt arrives before the send call even returns.
	for _, receipt := range []string{OutboxRead, OutboxDelivered, OutboxRead} {
		if err := d.ApplyReceipt(t.Context(), deviceID, []string{"WA1"}, receipt); err != nil {
			t.Fatal(err)
		}
	}
	sent := inbound("WA1", "a@lid", "")
	sent.FromMe = true
	if err := d.CompleteSend(t.Context(), deviceID, id, sent); err != nil {
		t.Fatal(err)
	}
	if err := d.EndSend(t.Context(), deviceID, id, OutboxFailed, "late error"); err != nil {
		t.Fatal(err)
	}
	if got := status(t, d, id); got != OutboxRead {
		t.Fatalf("the status went back to %s", got)
	}
	if got := messageStatusOf(t, d, deviceID, "WA1"); got != OutboxRead {
		t.Errorf("the stored message says %q", got)
	}
	// One READ, then the send itself.
	if n := one[int](t, d, `SELECT count(*) FROM device_event WHERE device_id = $1`, deviceID); n != 2 {
		t.Errorf("%d events", n)
	}
}

func TestStaleMessagesExpireWithTheDeviceOffline(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	exec(t, d, `UPDATE outbox_message SET expires_at = now() - interval '1 second' WHERE id = $1`, id)
	if item, _ := d.ClaimNext(t.Context(), deviceID, "W"); item != nil {
		t.Fatalf("sent an expired message: %+v", item)
	}
	if err := d.ExpireStale(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := status(t, d, id); got != OutboxFailed {
		t.Fatalf("got %s", got)
	}
}

func TestSetStatusWritesStateTimelineAndEvents(t *testing.T) {
	d, deviceID := testDB(t)
	on, off := true, false
	if err := d.LinkJID(t.Context(), deviceID, "5511:3@s.whatsapp.net"); err != nil {
		t.Fatal(err)
	}
	if err := d.SetStatus(t.Context(), deviceID, StatusChange{
		Status: policy.Connected, Identifier: "5511", AutoConnect: &on,
	}); err != nil {
		t.Fatal(err)
	}
	resumable, err := d.DevicesToResume(t.Context(), time.Now().Add(-time.Hour))
	if err != nil || !containsDevice(resumable, deviceID) {
		t.Fatalf("a connected device would not be resumed: %v, %v", resumable, err)
	}

	if err := d.SetStatus(t.Context(), deviceID, StatusChange{
		Status: policy.LoggedOut, Reason: "logged_out", Code: 401, AutoConnect: &off, Unlink: true,
		Alert: &Alert{Kind: AlertSessionStopped, Reason: "logged_out", Code: 401},
	}); err != nil {
		t.Fatal(err)
	}
	device, err := d.FindDevice(t.Context(), deviceID)
	if err != nil || device.WaJID != "" {
		t.Errorf("still linked: %+v, %v", device, err)
	}
	if got := one[string](t, d, `SELECT identifier FROM device WHERE id = $1`, deviceID); got != "5511" {
		t.Errorf("the identifier was lost: %q", got)
	}
	if n := one[int](t, d, `SELECT count(*) FROM device_connection_log WHERE device_id = $1`, deviceID); n != 2 {
		t.Errorf("%d timeline entries", n)
	}
	raw := one[[]byte](t, d, `SELECT payload FROM device_event WHERE device_id = $1 AND type = 'device.alert'`, deviceID)
	var alert Alert
	if err := json.Unmarshal(raw, &alert); err != nil || alert.Kind != AlertSessionStopped || alert.Code != 401 {
		t.Errorf("alert: %s, %v", raw, err)
	}
}

func TestSettleStaleLeavesResumableDevicesAlone(t *testing.T) {
	d, deviceID := testDB(t)
	exec(t, d, `UPDATE device SET status = 'QR_PENDING' WHERE id = $1`, deviceID)
	if err := d.SettleStale(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `SELECT status::text FROM device WHERE id = $1`, deviceID); got != "DISCONNECTED" {
		t.Errorf("a pairing that died still shows %s", got)
	}
	exec(t, d, `UPDATE device SET status = 'CONNECTED', auto_connect = true, wa_jid = 'x' WHERE id = $1`, deviceID)
	if err := d.SettleStale(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `SELECT status::text FROM device WHERE id = $1`, deviceID); got != "CONNECTED" {
		t.Errorf("a resumable device was changed to %s", got)
	}
}

func containsDevice(devices []Device, id string) bool {
	for _, device := range devices {
		if device.ID == id {
			return true
		}
	}
	return false
}
