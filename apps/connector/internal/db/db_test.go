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
	exec(t, database, `INSERT INTO device (id, account_id, name, signing_secret, updated_at) VALUES ($1, $2, 'test', 's', now())`, deviceID, accountID)
	exec(t, database, `INSERT INTO device_whatsapp (device_id) VALUES ($1)`, deviceID)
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
		Type: "text", Content: `{"text":"oi"}`, Raw: `{"conversation":"oi"}`, SentAt: time.Now(),
	}
}

// enqueue is what the API does when it accepts a send: the chat of the JID,
// and a PENDING message in it with what to send.
func enqueue(t *testing.T, d *DB, deviceID, toJID string, firstContact bool, age time.Duration) string {
	t.Helper()
	id := uuid.NewString()
	exec(t, d, `
		INSERT INTO chat (account_id, device_id, jid, is_group, updated_at)
		SELECT account_id, id, $2, $2 LIKE '%@g.us', now() FROM device WHERE id = $1
		ON CONFLICT (device_id, jid) DO NOTHING`, deviceID, toJID)
	exec(t, d, `
		INSERT INTO message (id, account_id, device_id, chat_id, type, content_type, content, outgoing,
			status, source, idempotency_key, request_hash, is_first_contact, send_after, expires_at,
			occurred_at, created_at, updated_at)
		SELECT $1, c.account_id, c.device_id, c.id, 'OUTBOUND', 'text', '{"text":"queued"}',
			'{"type":"text","text":"queued"}', 'PENDING', 'api', $1, 'h', $4,
			now() - make_interval(secs => $5), now() + interval '1 hour',
			now() - make_interval(secs => $5), now() - make_interval(secs => $5), now()
		FROM chat c WHERE c.device_id = $2 AND c.jid = $3`,
		id, deviceID, toJID, firstContact, age.Seconds())
	return id
}

func status(t *testing.T, d *DB, id string) string {
	t.Helper()
	return one[string](t, d, `SELECT status::text FROM message WHERE id = $1`, id)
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
		JOIN chat c ON c.id = m.chat_id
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
		exec(t, d, `INSERT INTO chat (account_id, device_id, jid)
			SELECT account_id, id, $2 FROM device WHERE id = $1`, deviceID, jid)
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
	if err := d.SeedChats(t.Context(), gone, []KnownChat{{Chat: Chat{JID: "1@lid"}}}); err != nil {
		t.Errorf("SeedChats: %v", err)
	}
	sent := inbound("WA2", "1@lid", "")
	sent.FromMe = true
	if err := d.CompleteSend(t.Context(), gone, uuid.NewString(), sent); err != nil {
		t.Errorf("CompleteSend: %v", err)
	}
	if err := d.RaiseAlert(t.Context(), gone, Alert{Kind: AlertPhoneInactive}); err != nil {
		t.Errorf("RaiseAlert: %v", err)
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
	// The two stored ones and the send that waits, which is a message too.
	if n := one[int](t, d, `
		SELECT count(*) FROM message m JOIN chat c ON c.id = m.chat_id
		WHERE c.device_id = $1 AND c.jid = '99@lid'`, deviceID); n != 3 {
		t.Errorf("%d messages moved", n)
	}
	if jid := one[string](t, d, `
		SELECT c.jid FROM message m JOIN chat c ON c.id = m.chat_id WHERE m.id = $1`, pending); jid != "99@lid" {
		t.Errorf("the queued send stayed at %s", jid)
	}
	if item, err := d.ClaimNext(t.Context(), deviceID, "W"); err != nil || item == nil || item.ToJID != "99@lid" {
		t.Errorf("the queued send would go to %+v, %v", item, err)
	}
}

func TestAChatThatGetsItsLIDKeepsItsID(t *testing.T) {
	d, deviceID := testDB(t)
	if err := d.SaveMessage(t.Context(), deviceID, inbound("OLD", "5511@s.whatsapp.net", "5511")); err != nil {
		t.Fatal(err)
	}
	before := one[string](t, d, `SELECT id FROM chat WHERE device_id = $1`, deviceID)
	if err := d.SaveMessage(t.Context(), deviceID, inbound("NEW", "99@lid", "5511")); err != nil {
		t.Fatal(err)
	}
	after := one[string](t, d, `
		SELECT string_agg(id || ' ' || jid || ' ' || unread_count, ',') FROM chat WHERE device_id = $1`, deviceID)
	if after != before+" 99@lid 2" {
		t.Errorf("got %q, want the chat %s", after, before)
	}
}

func TestTwoChatsOfOnePersonBecomeOne(t *testing.T) {
	d, deviceID := testDB(t)
	start := time.Now()
	save := func(waID, jid, phone, replyTo string, after time.Duration) {
		t.Helper()
		message := inbound(waID, jid, phone)
		message.ReplyToWaID, message.SentAt = replyTo, start.Add(after)
		if err := d.SaveMessage(t.Context(), deviceID, message); err != nil {
			t.Fatal(err)
		}
	}
	id := func(where string) string {
		t.Helper()
		return one[string](t, d, `SELECT id FROM `+where, deviceID)
	}
	// While its phone is unknown, the LID is another chat.
	save("ON-LID", "99@lid", "", "", 0)
	save("BOTH", "99@lid", "", "", time.Second)
	save("BOTH", "5511@s.whatsapp.net", "5511", "", time.Second)
	save("ON-PHONE", "5511@s.whatsapp.net", "5511", "", time.Minute)
	save("ANSWER", "5511@s.whatsapp.net", "5511", "ON-PHONE", 2*time.Minute)
	lidChat := id(`chat WHERE jid = '99@lid' AND device_id = $1`)
	quoted := id(`message WHERE wa_message_id = 'ON-PHONE' AND device_id = $1`)
	answer := id(`message WHERE wa_message_id = 'ANSWER' AND device_id = $1`)

	// Nothing new comes with the merge, so that all the state is from the move.
	if err := d.SeedChats(t.Context(), deviceID, []KnownChat{{
		Chat: Chat{JID: "99@lid", Phone: "5511"}, LastMessageAt: start,
	}}); err != nil {
		t.Fatal(err)
	}

	var chatID, newest string
	var unread int
	var lastInbound time.Time
	err := d.pool.QueryRow(t.Context(), `
		SELECT id, unread_count, last_message->>'id', last_inbound_at FROM chat WHERE device_id = $1`,
		deviceID).Scan(&chatID, &unread, &newest, &lastInbound)
	if err != nil || chatID != lidChat || unread != 4 || newest != answer || lastInbound.Before(start.Add(time.Minute)) {
		t.Errorf("chat %s (want %s), %d unread, newest %s, last inbound %s, %v",
			chatID, lidChat, unread, newest, lastInbound, err)
	}
	if n := one[int](t, d, `SELECT count(*) FROM chat WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d chats for one person", n)
	}
	if got := one[string](t, d, `
		SELECT string_agg(wa_message_id, ' ' ORDER BY occurred_at) FROM message
		WHERE device_id = $1 AND chat_id = $2`, deviceID, lidChat); got != "ON-LID BOTH ON-PHONE ANSWER" {
		t.Errorf("the chat has %q", got)
	}
	if n := one[int](t, d, `SELECT count(*) FROM message WHERE device_id = $1`, deviceID); n != 4 {
		t.Errorf("%d messages are stored", n)
	}
	if got := one[string](t, d, `SELECT reply_to_message_id FROM message WHERE id = $1`, answer); got != quoted {
		t.Errorf("the answer points to %s, want %s", got, quoted)
	}
}

// The moved messages are an UPDATE, which brings no chat back: a live chat that
// merges into a deleted one must leave the one that stays live.
func TestALiveChatMergedIntoADeletedOneKeepsItLive(t *testing.T) {
	d, deviceID := testDB(t)
	start := time.Now()
	for _, m := range []Message{inbound("ON-LID", "99@lid", ""), inbound("ON-PHONE", "5511@s.whatsapp.net", "5511")} {
		m.SentAt = start
		if err := d.SaveMessage(t.Context(), deviceID, m); err != nil {
			t.Fatal(err)
		}
	}
	exec(t, d, `UPDATE chat SET deleted_at = now() WHERE device_id = $1 AND jid = '99@lid'`, deviceID)

	// Nothing new comes with the merge: only the move can bring it back.
	if err := d.SeedChats(t.Context(), deviceID, []KnownChat{{
		Chat: Chat{JID: "99@lid", Phone: "5511"}, LastMessageAt: start,
	}}); err != nil {
		t.Fatal(err)
	}
	if n := one[int](t, d, `SELECT count(*) FROM chat WHERE device_id = $1`, deviceID); n != 1 {
		t.Fatalf("%d chats for one person", n)
	}
	if one[bool](t, d, `SELECT deleted_at IS NOT NULL FROM chat WHERE device_id = $1`, deviceID) {
		t.Error("the live conversation was hidden by the merge")
	}
}

// The chat of the LID can be created between the lock and the rename.
func TestAChatGetsItsLIDWhileTheChatOfThatLIDIsCreated(t *testing.T) {
	d, deviceID := testDB(t)
	if err := d.SaveMessage(t.Context(), deviceID, inbound("OLD", "5511@s.whatsapp.net", "5511")); err != nil {
		t.Fatal(err)
	}
	other, err := d.pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = other.Rollback(context.Background()) }()
	if _, err := upsertChat(t.Context(), other, deviceID, Chat{JID: "99@lid"}, time.Now(), false); err != nil {
		t.Fatal(err)
	}

	saved := make(chan error, 1)
	go func() { saved <- d.SaveMessage(t.Context(), deviceID, inbound("NEW", "99@lid", "5511")) }()
	waitUntil(t, d, `SELECT EXISTS (
		SELECT 1 FROM pg_stat_activity
		WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE 'UPDATE chat SET jid%')`)
	if err := other.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := <-saved; err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `
		SELECT string_agg(c.jid || ' ' || c.unread_count, ',') FROM chat c WHERE c.device_id = $1`,
		deviceID); got != "99@lid 2" {
		t.Errorf("got %q", got)
	}
}

func waitUntil(t *testing.T, d *DB, condition string) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		if one[bool](t, d, condition) {
			return
		}
	}
	t.Fatal("it never happened")
}

func TestAMessageKeepsWhatItAnswersAndItsMedia(t *testing.T) {
	d, deviceID := testDB(t)
	row := func(waID string) string {
		t.Helper()
		return one[string](t, d, `
			SELECT concat_ws(' ', m.type, m.content_type, COALESCE(q.wa_message_id, '-'), m.has_media,
				COALESCE(m.media_mime_type, '-'), COALESCE(m.media_size::text, '-'), m.is_forwarded,
				COALESCE(m.source::text, '-'), m.account_id = d.account_id)
			FROM message m JOIN device d ON d.id = m.device_id
			LEFT JOIN message q ON q.id = m.reply_to_message_id
			WHERE m.device_id = $1 AND m.wa_message_id = $2`, deviceID, waID)
	}
	photo := inbound("PHOTO", "1@lid", "")
	photo.Type, photo.HasMedia, photo.MediaMime, photo.MediaSize = "image", true, "image/png", 10
	photo.IsForwarded = true
	huge := inbound("HUGE", "1@lid", "")
	huge.Type, huge.HasMedia, huge.MediaMime, huge.MediaSize = "video", true, "video/mp4", 1<<31
	huge.ReplyToWaID = "PHOTO"
	huge.FromMe = true
	lost := inbound("LOST", "1@lid", "")
	lost.ReplyToWaID = "NEVER-STORED"
	// WhatsApp's ids are only unique inside a chat.
	elsewhere := inbound("ELSEWHERE", "2@lid", "")
	elsewhere.ReplyToWaID = "PHOTO"
	for _, message := range []Message{photo, huge, lost, elsewhere} {
		if err := d.SaveMessage(t.Context(), deviceID, message); err != nil {
			t.Fatal(err)
		}
	}
	for waID, want := range map[string]string{
		"PHOTO":     "INBOUND image - t image/png 10 t - t",
		"HUGE":      "OUTBOUND video PHOTO t video/mp4 - f phone t",
		"LOST":      "INBOUND text - f - - f - t",
		"ELSEWHERE": "INBOUND text - f - - f - t",
	} {
		if got := row(waID); got != want {
			t.Errorf("%s: %q, want %q", waID, got, want)
		}
	}

	stored, err := d.FindOwnByWaID(t.Context(), deviceID, "HUGE")
	if err != nil || stored.ChatJID != "1@lid" || stored.Raw != `{"conversation":"oi"}` {
		t.Errorf("got %+v, %v", stored, err)
	}
	if _, err := d.FindOwnByWaID(t.Context(), deviceID, "PHOTO"); !errors.Is(err, ErrNotFound) {
		t.Errorf("a received message counts as ours: %v", err)
	}
	exec(t, d, `UPDATE message SET raw = NULL WHERE device_id = $1`, deviceID)
	if _, err := d.FindOwnByWaID(t.Context(), deviceID, "HUGE"); !errors.Is(err, ErrNotFound) {
		t.Errorf("a message without its original: %v", err)
	}
}

func TestASendKeepsWhoAskedForIt(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	exec(t, d, `UPDATE message SET source = 'mcp', sent_by_user_id = 'user' WHERE id = $1`, id)
	if _, err := d.ClaimNext(t.Context(), deviceID, "WA1"); err != nil {
		t.Fatal(err)
	}
	sent := inbound("WA1", "a@lid", "")
	sent.FromMe = true
	if err := d.CompleteSend(t.Context(), deviceID, id, sent); err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `
		SELECT concat_ws(' ', source, sent_by_user_id, status) FROM message WHERE device_id = $1`,
		deviceID); got != "mcp user SERVER_ACK" {
		t.Errorf("got %q", got)
	}
	if !one[bool](t, d, `
		SELECT e.payload->>'chatId' = c.id AND e.payload->>'chatJid' = c.jid
		FROM device_event e JOIN chat c USING (device_id) WHERE device_id = $1`, deviceID) {
		t.Error("the event does not say which chat it is")
	}
}

// A chat deleted in the dashboard (`chat.deleted_at`) is still the person's
// one chat: the connector finds it by its JID, and a new message, received or
// sent, brings it back with its history (trackChat). The history a sync
// imports does not.
func TestANewMessageBringsBackADeletedChat(t *testing.T) {
	d, deviceID := testDB(t)
	ctx := t.Context()
	deleted := func() bool {
		return one[bool](t, d, `
			SELECT deleted_at IS NOT NULL FROM chat WHERE device_id = $1 AND jid = 'a@lid'`, deviceID)
	}
	if err := d.SaveMessage(ctx, deviceID, inbound("WA1", "a@lid", "5511")); err != nil {
		t.Fatal(err)
	}
	chatID := one[string](t, d, `SELECT id FROM chat WHERE device_id = $1`, deviceID)

	exec(t, d, `UPDATE chat SET deleted_at = now() WHERE id = $1`, chatID)
	if err := d.SaveMessage(ctx, deviceID, inbound("WA2", "a@lid", "5511")); err != nil {
		t.Fatal(err)
	}
	if deleted() {
		t.Error("a received message did not bring the chat back")
	}

	exec(t, d, `UPDATE chat SET deleted_at = now() WHERE id = $1`, chatID)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	if _, err := d.ClaimNext(ctx, deviceID, "WA3"); err != nil {
		t.Fatal(err)
	}
	sent := inbound("WA3", "a@lid", "")
	sent.FromMe = true
	if err := d.CompleteSend(ctx, deviceID, id, sent); err != nil {
		t.Fatal(err)
	}
	if deleted() {
		t.Error("a sent message did not bring the chat back")
	}
	if n := one[int](t, d, `SELECT count(*) FROM message WHERE chat_id = $1`, chatID); n != 3 {
		t.Errorf("the chat came back with %d messages, want its history (3)", n)
	}
	if n := one[int](t, d, `SELECT count(*) FROM chat WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d chats: the deleted one was not found again", n)
	}
}

// Who waits for an answer is on the chat, written with each message that is
// really stored (trackChat), as the API does for its channels
// (recordChatActivity): the same cases as its specs.
func TestTheChatKnowsSinceWhenThePersonWaits(t *testing.T) {
	d, deviceID := testDB(t)
	start := time.Now().UTC().Truncate(time.Second)
	message := func(waID, jid, phone string, fromMe bool, minute int) Message {
		m := inbound(waID, jid, phone)
		m.FromMe, m.SentAt = fromMe, start.Add(time.Duration(minute)*time.Minute)
		return m
	}
	save := func(waID, jid, phone string, fromMe bool, minute int) {
		t.Helper()
		if err := d.SaveMessage(t.Context(), deviceID, message(waID, jid, phone, fromMe, minute)); err != nil {
			t.Fatal(err)
		}
	}
	// "w<minute> a<minute>", with "-" for none.
	expect := func(jid, want string) {
		t.Helper()
		got := one[string](t, d, `
			SELECT COALESCE('w' || (extract(epoch FROM waiting_since - $3::timestamp) / 60)::int, '-')
				|| ' ' || COALESCE('a' || (extract(epoch FROM answered_at - $3::timestamp) / 60)::int, '-')
			FROM chat WHERE device_id = $1 AND jid = $2`, deviceID, jid, start)
		if got != want {
			t.Errorf("%s has %q, want %q", jid, got, want)
		}
	}

	save("IN1", "a@lid", "", false, 1)
	save("IN2", "a@lid", "", false, 2)
	expect("a@lid", "w1 -")
	// WhatsApp delivers it again: nothing moves.
	save("IN2", "a@lid", "", false, 2)
	expect("a@lid", "w1 -")
	save("OUT3", "a@lid", "", true, 3)
	expect("a@lid", "- a3")
	// A message saved late, older than the answer, does not reopen the wait.
	save("LATE", "a@lid", "", false, 2)
	expect("a@lid", "- a3")
	save("IN5", "a@lid", "", false, 5)
	save("IN7", "a@lid", "", false, 7)
	expect("a@lid", "w5 a3")
	// An answer saved late, between two of theirs, leaves the wait at the second.
	save("OUT6", "a@lid", "", true, 6)
	expect("a@lid", "w7 a6")
	// A notice of WhatsApp neither waits nor answers.
	notice := message("SYS", "a@lid", "", true, 8)
	notice.Type = "system"
	if err := d.SaveMessage(t.Context(), deviceID, notice); err != nil {
		t.Fatal(err)
	}
	expect("a@lid", "w7 a6")

	// The imported history counts too, and what is already stored does not
	// count twice.
	history := []Message{
		message("H1", "h@lid", "", false, 1), message("H2", "h@lid", "", true, 2),
		message("H3", "h@lid", "", false, 3),
	}
	for range 2 {
		if err := d.SaveHistory(t.Context(), deviceID, history[0].Chat, history); err != nil {
			t.Fatal(err)
		}
	}
	expect("h@lid", "w3 a2")

	// Two chats of one person become one: the last answer of the two, and the
	// first message after it.
	save("P-IN1", "5511@s.whatsapp.net", "5511", false, 1)
	save("P-OUT4", "5511@s.whatsapp.net", "5511", true, 4)
	expect("5511@s.whatsapp.net", "- a4")
	save("L-IN2", "99@lid", "", false, 2)
	save("L-IN6", "99@lid", "", false, 6)
	expect("99@lid", "w2 -")
	save("L-IN9", "99@lid", "5511", false, 9)
	expect("99@lid", "w6 a4")
	if n := one[int](t, d, `SELECT count(*) FROM chat WHERE device_id = $1 AND jid LIKE '5511@%'`, deviceID); n != 0 {
		t.Errorf("%d chats left under the phone, want them merged", n)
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
			SELECT COALESCE(m.wa_message_id, '-') || ' ' || COALESCE(c.last_message->>'status', '-')
				|| ' ' || c.unread_count
			FROM chat c LEFT JOIN message m ON m.chat_id = c.id AND message_snapshot(m) = c.last_message
			WHERE c.device_id = $1 AND c.jid = $2`, deviceID, jid)
		if got != want {
			t.Errorf("%s keeps %q, want %q", jid, got, want)
		}
	}
	receipt := func(waID, status string) {
		t.Helper()
		if err := d.ApplyReceipt(t.Context(), deviceID, []string{waID}, status, time.Now()); err != nil {
			t.Fatal(err)
		}
	}

	save("OURS", "5511@s.whatsapp.net", "5511", true, time.Second)
	save("LATE", "5511@s.whatsapp.net", "5511", false, 0)
	expect("5511@s.whatsapp.net", "OURS SERVER_ACK 1")
	receipt("OURS", OutboxRead)
	expect("5511@s.whatsapp.net", "OURS READ 1")

	// The chat moves to its LID. The newest message may be on either side.
	save("OLDER", "99@lid", "5511", false, -time.Minute)
	expect("99@lid", "OURS READ 2")
	save("NEWEST", "99@lid", "5511", false, time.Minute)
	expect("99@lid", "NEWEST - 3")
	receipt("OURS", OutboxRead) // not the newest any more
	expect("99@lid", "NEWEST - 3")

	// The API marks as read what somebody else wrote (`markChatRead`): the
	// trigger counts again, whatever the chat's JID was when it came.
	exec(t, d, `
		UPDATE message SET read_at = now()
		WHERE device_id = $1 AND type = 'INBOUND' AND wa_message_id = ANY($2)`,
		deviceID, []string{"NEWEST", "LATE", "OURS"})
	expect("99@lid", "NEWEST - 1")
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

// The API's replies lock the chats they change in the order of their ids. The
// seed holds no chat while it waits for one with a smaller id, whatever the
// order of the history and of the JIDs.
func TestSeedingLocksTheChatsThatExistInTheOrderOfTheirIDs(t *testing.T) {
	d, deviceID := testDB(t)
	suffix := uuid.NewString()[8:]
	low, high := "00000000"+suffix, "ffffffff"+suffix
	// The JIDs sort the other way round, and so does the history below.
	for id, jid := range map[string]string{high: "a@lid", low: "b@lid"} {
		exec(t, d, `INSERT INTO chat (id, account_id, device_id, jid)
			SELECT $2, account_id, id, $3 FROM device WHERE id = $1`, deviceID, id, jid)
	}
	holder, err := d.pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Rollback(context.Background()) }()
	if _, err := holder.Exec(t.Context(), `SELECT 1 FROM chat WHERE id = $1 FOR UPDATE`, low); err != nil {
		t.Fatal(err)
	}

	seeded := make(chan error, 1)
	go func() {
		seeded <- d.SeedChats(t.Context(), deviceID, []KnownChat{
			{Chat: Chat{JID: "a@lid"}, LastMessageAt: time.Now()},
			{Chat: Chat{JID: "new@lid"}, LastMessageAt: time.Now()},
			{Chat: Chat{JID: "b@lid"}, LastMessageAt: time.Now()},
		})
	}()
	waitUntil(t, d, `SELECT EXISTS (
		SELECT 1 FROM pg_stat_activity
		WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FROM chat WHERE device_id%')`)
	free := one[int](t, d, `SELECT count(*)::int FROM (
		SELECT 1 FROM chat WHERE id = $1 FOR UPDATE SKIP LOCKED) free`, high)
	if free != 1 {
		t.Error("the seed holds the chat with the larger id while it waits for the smaller one")
	}
	if err := holder.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := <-seeded; err != nil {
		t.Fatal(err)
	}
	if n := one[int](t, d, `SELECT count(*)::int FROM chat WHERE device_id = $1 AND last_message_at IS NOT NULL`, deviceID); n != 3 {
		t.Errorf("%d chats seeded, want 3", n)
	}
}

// The API's replies compare created_at with when a chat was announced or
// dismissed, and they hold the chat meanwhile. A message whose transaction
// began before that, and that was stored after it, is dated after it.
func TestAMessageIsDatedWhenItIsStoredNotWhenItsTransactionBegan(t *testing.T) {
	d, deviceID := testDB(t)
	if err := d.SaveMessage(t.Context(), deviceID, inbound("FIRST", "1@lid", "")); err != nil {
		t.Fatal(err)
	}
	holder, err := d.pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Rollback(context.Background()) }()
	if _, err := holder.Exec(t.Context(),
		`SELECT 1 FROM chat WHERE device_id = $1 AND jid = '1@lid' FOR UPDATE`, deviceID); err != nil {
		t.Fatal(err)
	}

	saved := make(chan error, 1)
	go func() { saved <- d.SaveMessage(t.Context(), deviceID, inbound("LATE", "1@lid", "")) }()
	waitUntil(t, d, `SELECT EXISTS (
		SELECT 1 FROM pg_stat_activity
		WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%INSERT INTO chat%')`)
	// What the replies do with the chat held: announce it, as of now.
	var announcedAt time.Time
	if err := holder.QueryRow(t.Context(), `
		UPDATE chat SET announced_at = clock_timestamp()
		WHERE device_id = $1 AND jid = '1@lid' RETURNING announced_at`, deviceID).Scan(&announcedAt); err != nil {
		t.Fatal(err)
	}
	// The column keeps milliseconds: the two must not round to the same one.
	if _, err := holder.Exec(t.Context(), `SELECT pg_sleep(0.005)`); err != nil {
		t.Fatal(err)
	}
	if err := holder.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := <-saved; err != nil {
		t.Fatal(err)
	}
	isAfter := one[bool](t, d, `
		SELECT m.created_at > c.announced_at FROM message m JOIN chat c ON c.id = m.chat_id
		WHERE m.device_id = $1 AND m.wa_message_id = 'LATE'`, deviceID)
	if !isAfter {
		t.Error("a message stored after the chat was announced is dated before it")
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
	if err := d.Reschedule(t.Context(), a1, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if item := claim(); item != nil {
		t.Fatalf("%s overtook %s", item.ID, a1)
	}
	if err := d.Reschedule(t.Context(), a1, time.Now()); err != nil {
		t.Fatal(err)
	}
	exec(t, d, `UPDATE message SET status = 'FAILED' WHERE id = $1`, a1)
	if item := claim(); item == nil || item.ID != a2 {
		t.Fatalf("the chat did not move on: %+v", item)
	}
}

func TestARetryKeepsItsWhatsAppID(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	first, _ := d.ClaimNext(t.Context(), deviceID, "FIRST")
	if err := d.Reschedule(t.Context(), id, time.Now().Add(-time.Second)); err != nil {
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
	if !one[bool](t, d, `SELECT outreach_paused_until > now() + interval '110 minutes' FROM device_whatsapp WHERE device_id = $1`, deviceID) {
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
	if err := d.ApplyReceipt(t.Context(), deviceID, []string{"WA-LOST"}, OutboxDelivered, time.Now()); err != nil {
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
		if err := d.ApplyReceipt(t.Context(), deviceID, ids, step.receipt, time.Now()); err != nil {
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

func TestAnEchoSavedBeforeItsSendIsCompletedStillNamesTheSend(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	if _, err := d.ClaimNext(t.Context(), deviceID, "ECHO1"); err != nil {
		t.Fatal(err)
	}
	// The socket answers late: WhatsApp's echo of the send is saved first.
	echo := inbound("ECHO1", "a@lid", "")
	echo.FromMe = true
	if err := d.SaveMessage(t.Context(), deviceID, echo); err != nil {
		t.Fatal(err)
	}
	if err := d.CompleteSend(t.Context(), deviceID, id, echo); err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `
		SELECT string_agg(concat_ws(' ', type, payload->>'origin', payload->>'outboxId' = $2), ',')
		FROM device_event WHERE device_id = $1`, deviceID, id); got != "message.sent pingo t" {
		t.Errorf("events %q", got)
	}
	if got := status(t, d, id); got != "SERVER_ACK" {
		t.Errorf("the send is %s", got)
	}

	// What the owner typed on the phone has no send.
	typed := inbound("TYPED", "a@lid", "")
	typed.FromMe = true
	if err := d.SaveMessage(t.Context(), deviceID, typed); err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `
		SELECT concat_ws(' ', payload->>'origin', payload ? 'outboxId') FROM device_event
		WHERE device_id = $1 ORDER BY seq DESC LIMIT 1`, deviceID); got != "phone f" {
		t.Errorf("a typed message: %q", got)
	}
}

// The queued row is the message: whoever comes first of the send's answer and
// its echo fills it, the other changes nothing, and the send is told once.
func TestASendAndItsEchoFillOneRowInEitherOrder(t *testing.T) {
	for _, echoFirst := range []bool{true, false} {
		d, deviceID := testDB(t)
		ctx := t.Context()
		id := enqueue(t, d, deviceID, "a@lid", false, 0)
		quoted := uuid.NewString()
		exec(t, d, `UPDATE message SET reply_to_message_id = $2, sent_by_user_id = 'user' WHERE id = $1`, id, quoted)
		item, err := d.ClaimNext(ctx, deviceID, "BOTH")
		if err != nil || item == nil || item.ID != id || item.ToJID != "a@lid" ||
			item.Outgoing != `{"type":"text","text":"queued"}` {
			t.Fatalf("claimed %+v, %v", item, err)
		}
		sent := inbound("BOTH", "a@lid", "")
		sent.FromMe, sent.Content = true, `{"text":"as WhatsApp has it"}`
		// The message it answers is not stored under WhatsApp's id here: what
		// the API wrote stays.
		sent.ReplyToWaID = "NOT-STORED"
		steps := []func() error{
			func() error { return d.CompleteSend(ctx, deviceID, id, sent) },
			func() error { return d.SaveMessage(ctx, deviceID, sent) },
		}
		if echoFirst {
			steps[0], steps[1] = steps[1], steps[0]
		}
		// A redelivered echo and a repeated answer change nothing either.
		for _, step := range append(steps, steps...) {
			if err := step(); err != nil {
				t.Fatal(err)
			}
		}
		if got := one[string](t, d, `
			SELECT concat_ws(' ', count(*), bool_and(id = $2), min(status::text), min(content),
				bool_and(raw IS NOT NULL), min(source::text), min(sent_by_user_id),
				bool_and(reply_to_message_id = $3), min(wa_message_id))
			FROM message WHERE device_id = $1`, deviceID, id, quoted); got != `1 t SERVER_ACK {"text":"as WhatsApp has it"} t api user t BOTH` {
			t.Errorf("echo first %v: the message is %q", echoFirst, got)
		}
		if got := one[string](t, d, `
			SELECT string_agg(concat_ws(' ', type, payload->>'origin',
				payload->>'outboxId' = $2, payload->>'messageId' = $2), ',')
			FROM device_event WHERE device_id = $1`, deviceID, id); got != "message.sent pingo t t" {
			t.Errorf("echo first %v: events %q", echoFirst, got)
		}
		if !one[bool](t, d, `
			SELECT answered_at IS NOT NULL AND last_message->>'id' = $2 FROM chat WHERE device_id = $1`,
			deviceID, id) {
			t.Errorf("echo first %v: the chat does not know the send", echoFirst)
		}
		// The connector answers a retry with it.
		if own, err := d.FindOwnByWaID(ctx, deviceID, "BOTH"); err != nil || own.Raw == "" {
			t.Errorf("echo first %v: %+v, %v", echoFirst, own, err)
		}
	}
}

// A message that WhatsApp sends again after it was deleted for everyone, or
// what the owner typed on the phone and arrives twice, is never written again.
func TestALateEchoWritesNothingAgain(t *testing.T) {
	d, deviceID := testDB(t)
	ctx := t.Context()
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	if _, err := d.ClaimNext(ctx, deviceID, "GONE"); err != nil {
		t.Fatal(err)
	}
	sent := inbound("GONE", "a@lid", "")
	sent.FromMe = true
	if err := d.CompleteSend(ctx, deviceID, id, sent); err != nil {
		t.Fatal(err)
	}
	change := MessageChange{ChatJID: "a@lid", WaID: "GONE", Outbound: true, Kind: ChangeDeleted, At: time.Now()}
	if err := d.ApplyChange(ctx, deviceID, change); err != nil {
		t.Fatal(err)
	}
	typed := inbound("TYPED", "a@lid", "")
	typed.FromMe = true
	for _, echo := range []Message{sent, typed, typed} {
		if err := d.SaveMessage(ctx, deviceID, echo); err != nil {
			t.Fatal(err)
		}
	}
	if !one[bool](t, d, `
		SELECT content = '{}' AND raw IS NULL AND deleted_at IS NOT NULL FROM message WHERE id = $1`, id) {
		t.Error("the echo brought back a deleted message")
	}
	if got := one[string](t, d, `
		SELECT string_agg(concat_ws(' ', wa_message_id, source), ',' ORDER BY wa_message_id)
		FROM message WHERE device_id = $1`, deviceID); got != "GONE api,TYPED phone" {
		t.Errorf("messages %q", got)
	}
	if got := one[string](t, d, `
		SELECT string_agg(concat_ws(' ', type, payload->>'origin'), ',' ORDER BY seq)
		FROM device_event WHERE device_id = $1`, deviceID); got != "message.sent pingo,message.updated,message.sent phone" {
		t.Errorf("events %q", got)
	}
}

// A send that ends without WhatsApp taking it stays in its chat: FAILED with
// why, or UNCERTAIN, which says why only in its event.
func TestASendThatEndsKeepsItsRow(t *testing.T) {
	for status, want := range map[string]string{OutboxFailed: "FAILED not_on_whatsapp t", OutboxUncertain: "UNCERTAIN"} {
		d, deviceID := testDB(t)
		id := enqueue(t, d, deviceID, "a@lid", false, 0)
		if _, err := d.ClaimNext(t.Context(), deviceID, "END"); err != nil {
			t.Fatal(err)
		}
		if err := d.EndSend(t.Context(), deviceID, id, status, "not_on_whatsapp"); err != nil {
			t.Fatal(err)
		}
		if got := one[string](t, d, `
			SELECT concat_ws(' ', status, error_reason, failed_at IS NOT NULL OR NULL) FROM message
			WHERE id = $1 AND content = '{"text":"queued"}'`, id); got != want {
			t.Errorf("%s: the message is %q", status, got)
		}
		if got := one[string](t, d, `
			SELECT concat_ws(' ', payload->>'status', payload->>'reason', payload->>'outboxId' = $2)
			FROM device_event WHERE device_id = $1`, deviceID, id); got != status+" not_on_whatsapp t" {
			t.Errorf("%s: event %q", status, got)
		}
		// It does not hold its chat.
		next := enqueue(t, d, deviceID, "a@lid", false, 0)
		if item, err := d.ClaimNext(t.Context(), deviceID, "NEXT"); err != nil || item == nil || item.ID != next {
			t.Errorf("%s: the chat did not move on: %+v, %v", status, item, err)
		}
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
		if err := d.ApplyReceipt(t.Context(), deviceID, []string{"WA1"}, receipt, time.Now()); err != nil {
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

func TestReceiptsSayWhenOnlyOnce(t *testing.T) {
	d, deviceID := testDB(t)
	for _, waID := range []string{"STEPS", "DIRECT"} {
		typed := inbound(waID, "a@lid", "")
		typed.FromMe = true
		if err := d.SaveMessage(t.Context(), deviceID, typed); err != nil {
			t.Fatal(err)
		}
	}
	// The person is in another time zone than the database.
	noon := time.Date(2026, 1, 2, 12, 0, 0, 0, time.FixedZone("", -3*60*60))
	receipt := func(waID, status string, at time.Time) {
		t.Helper()
		if err := d.ApplyReceipt(t.Context(), deviceID, []string{waID}, status, at); err != nil {
			t.Fatal(err)
		}
	}
	receipt("STEPS", OutboxDelivered, noon)
	receipt("STEPS", OutboxDelivered, noon.Add(time.Hour))
	receipt("STEPS", OutboxRead, noon.Add(2*time.Hour))
	receipt("STEPS", OutboxRead, noon.Add(3*time.Hour))
	receipt("DIRECT", OutboxRead, noon)
	receipt("DIRECT", OutboxDelivered, noon.Add(time.Hour))
	for waID, want := range map[string]string{"STEPS": "15:00 17:00", "DIRECT": "15:00 15:00"} {
		if got := one[string](t, d, `
			SELECT to_char(delivered_at, 'HH24:MI') || ' ' || to_char(read_at, 'HH24:MI') FROM message
			WHERE device_id = $1 AND wa_message_id = $2`, deviceID, waID); got != want {
			t.Errorf("%s: delivered and read at %s, want %s", waID, got, want)
		}
	}
}

func TestAReceiptThatCameFirstSetsTheTimes(t *testing.T) {
	for receipt, want := range map[string]string{OutboxDelivered: "t f", OutboxRead: "t t"} {
		d, deviceID := testDB(t)
		waID := "FIRST-" + receipt // unique in the whole queue
		id := enqueue(t, d, deviceID, "a@lid", false, 0)
		if _, err := d.ClaimNext(t.Context(), deviceID, waID); err != nil {
			t.Fatal(err)
		}
		if err := d.ApplyReceipt(t.Context(), deviceID, []string{waID}, receipt, time.Now()); err != nil {
			t.Fatal(err)
		}
		sent := inbound(waID, "a@lid", "")
		sent.FromMe = true
		if err := d.CompleteSend(t.Context(), deviceID, id, sent); err != nil {
			t.Fatal(err)
		}
		if got := one[string](t, d, `
			SELECT concat_ws(' ', delivered_at IS NOT NULL, read_at IS NOT NULL) FROM message
			WHERE device_id = $1`, deviceID); got != want {
			t.Errorf("%s: %q, want %q", receipt, got, want)
		}
	}
}

func TestStaleMessagesExpireWithTheDeviceOffline(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	exec(t, d, `UPDATE message SET expires_at = now() - interval '1 second' WHERE id = $1`, id)
	if item, _ := d.ClaimNext(t.Context(), deviceID, "W"); item != nil {
		t.Fatalf("sent an expired message: %+v", item)
	}
	if err := d.ExpireStale(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := status(t, d, id); got != OutboxFailed {
		t.Fatalf("got %s", got)
	}
	// It stays in the chat, with why, and the caller is told.
	if got := one[string](t, d, `
		SELECT concat_ws(' ', error_reason, failed_at IS NOT NULL) FROM message WHERE id = $1`, id); got != "expired t" {
		t.Errorf("the failed message says %q", got)
	}
	if got := one[string](t, d, `
		SELECT concat_ws(' ', type, payload->>'status', payload->>'reason', payload->>'outboxId' = $2)
		FROM device_event WHERE device_id = $1`, deviceID, id); got != "message.status FAILED expired t" {
		t.Errorf("event %q", got)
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
	// Only the connection is remembered, for the storm breaker.
	if n := one[int](t, d, `SELECT cardinality(recent_connections) FROM device_whatsapp WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d recent connections", n)
	}
	raw := one[[]byte](t, d, `SELECT payload FROM device_event WHERE device_id = $1 AND type = 'device.alert'`, deviceID)
	var alert Alert
	if err := json.Unmarshal(raw, &alert); err != nil || alert.Kind != AlertSessionStopped || alert.Code != 401 {
		t.Errorf("alert: %s, %v", raw, err)
	}
}

func TestSettleStaleLeavesResumableDevicesAlone(t *testing.T) {
	d, deviceID := testDB(t)
	exec(t, d, `UPDATE device_whatsapp SET status = 'QR_PENDING' WHERE device_id = $1`, deviceID)
	if err := d.SettleStale(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `SELECT status::text FROM device_whatsapp WHERE device_id = $1`, deviceID); got != "DISCONNECTED" {
		t.Errorf("a pairing that died still shows %s", got)
	}
	exec(t, d, `UPDATE device_whatsapp SET status = 'CONNECTED', auto_connect = true, wa_jid = 'x' WHERE device_id = $1`, deviceID)
	if err := d.SettleStale(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `SELECT status::text FROM device_whatsapp WHERE device_id = $1`, deviceID); got != "CONNECTED" {
		t.Errorf("a resumable device was changed to %s", got)
	}
}

func TestAnOfficialDeviceDoesNotExistHere(t *testing.T) {
	d, deviceID := testDB(t)
	ctx, official := t.Context(), uuid.NewString()
	exec(t, d, `
		INSERT INTO device (id, account_id, type, name, identifier, signing_secret, updated_at)
		SELECT $2, account_id, 'WHATSAPP_OFFICIAL', 'official', '5599', 's', '2026-01-01' FROM device WHERE id = $1`,
		deviceID, official)
	exec(t, d, `
		INSERT INTO chat (account_id, device_id, type, phone)
		SELECT account_id, id, type, '5511' FROM device WHERE id = $1`, official)

	message := inbound("WA1", "1@lid", "5511")
	for name, run := range map[string]func() error{
		"SetStatus": func() error {
			return d.SetStatus(ctx, official, StatusChange{
				Status: policy.Connected, Identifier: "1", AutoConnect: new(true),
				Alert: &Alert{Kind: AlertSessionStopped},
			})
		},
		"TouchPhone":     func() error { return d.TouchPhone(ctx, official, time.Now()) },
		"PauseOutreach":  func() error { return d.PauseOutreach(ctx, official, time.Now().Add(time.Hour), "r", 1) },
		"ResumeOutreach": func() error { return d.ResumeOutreach(ctx, official) },
		"SettleStale":    func() error { return d.SettleStale(ctx) },
		"SaveMessage":    func() error { return d.SaveMessage(ctx, official, message) },
		"SeedChats": func() error {
			return d.SeedChats(ctx, official, []KnownChat{{Chat: message.Chat, LastMessageAt: time.Now()}})
		},
	} {
		if err := run(); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	for name, run := range map[string]func() error{
		"FindDevice":     func() error { _, err := d.FindDevice(ctx, official); return err },
		"LinkJID":        func() error { return d.LinkJID(ctx, official, "official:1@s.whatsapp.net") },
		"SetAutoConnect": func() error { return d.SetAutoConnect(ctx, official, true) },
	} {
		if err := run(); !errors.Is(err, ErrNotFound) {
			t.Errorf("%s: %v", name, err)
		}
	}

	resumable, err := d.DevicesToResume(ctx, time.Now().Add(-time.Hour))
	if err != nil || containsDevice(resumable, official) {
		t.Errorf("it would be resumed: %v, %v", resumable, err)
	}
	linked, err := d.LinkedJIDs(ctx)
	if err != nil || linked["official:1@s.whatsapp.net"] {
		t.Errorf("it is linked: %v", err)
	}
	// Its sends are in the same table and are never the connector's: one
	// that waits is not claimed, and no sweep settles one (an expired one, or
	// one that looks claimed).
	waiting, claimed := uuid.NewString(), uuid.NewString()
	for id, status := range map[string]string{waiting: "PENDING", claimed: "SENDING"} {
		exec(t, d, `
			INSERT INTO message (id, account_id, device_id, chat_id, type, content_type, content, outgoing,
				status, source, idempotency_key, request_hash, send_after, expires_at, occurred_at, updated_at)
			SELECT $1, c.account_id, c.device_id, c.id, 'OUTBOUND', 'text', '{}', '{"type":"text"}',
				$3::message_status, 'api', $1, 'h', now() - interval '1 hour', now() - interval '1 minute',
				now(), now()
			FROM chat c WHERE c.device_id = $2`, id, official, status)
	}
	exec(t, d, `UPDATE message SET expires_at = now() + interval '1 hour' WHERE id = $1`, claimed)
	if item, err := d.ClaimNext(ctx, official, "W"); err != nil || item != nil {
		t.Errorf("it would send: %+v, %v", item, err)
	}
	exec(t, d, `UPDATE message SET expires_at = now() - interval '1 minute' WHERE id = $1`, claimed)
	if err := d.ExpireStale(ctx); err != nil {
		t.Fatal(err)
	}
	if err := d.RecoverInterrupted(ctx); err != nil {
		t.Fatal(err)
	}
	if err := d.EndSend(ctx, official, claimed, OutboxFailed, "r"); err != nil {
		t.Fatal(err)
	}
	if got := status(t, d, waiting) + " " + status(t, d, claimed); got != "PENDING SENDING" {
		t.Errorf("its sends were settled here: %s", got)
	}
	exec(t, d, `DELETE FROM message WHERE device_id = $1`, official)
	if !one[bool](t, d, `
		SELECT identifier = '5599' AND updated_at = '2026-01-01'
		  AND (SELECT count(*) FROM chat WHERE device_id = device.id) = 1
		  AND NOT EXISTS (SELECT 1 FROM device_whatsapp WHERE device_id = device.id)
		  AND NOT EXISTS (SELECT 1 FROM message WHERE device_id = device.id)
		  AND NOT EXISTS (SELECT 1 FROM device_event WHERE device_id = device.id)
		FROM device WHERE id = $1`, official) {
		t.Error("something changed the official device")
	}
}

func TestAnEventWakesTheAPIOnlyWhenItIsSaved(t *testing.T) {
	d, deviceID := testDB(t)
	conn, err := d.pool.Acquire(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	// A closed connection does not go back to the pool still listening.
	defer func() { _ = conn.Hijack().Close(context.Background()) }()
	if _, err := conn.Exec(t.Context(), `LISTEN device_events`); err != nil {
		t.Fatal(err)
	}
	received := func(wait time.Duration) string {
		ctx, cancel := context.WithTimeout(t.Context(), wait)
		defer cancel()
		notification, err := conn.Conn().WaitForNotification(ctx)
		if err != nil {
			return ""
		}
		return notification.Payload
	}

	tx, err := d.pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if err := appendEvent(t.Context(), tx, deviceID, EventDeviceAlert, Alert{}); err != nil {
		t.Fatal(err)
	}
	// This proves that the listener works, and that the open event says nothing.
	exec(t, d, `SELECT pg_notify('device_events', 'other')`)
	if got := received(5 * time.Second); got != "other" {
		t.Fatalf("got %q before the commit", got)
	}
	if err := tx.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := received(5 * time.Second); got != deviceID {
		t.Errorf("got %q, want the device", got)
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

func TestASessionRemembersItsRecentConnectionsForTheStormBreaker(t *testing.T) {
	d, deviceID := testDB(t)
	on := true
	exec(t, d, `UPDATE device_whatsapp SET wa_jid = 'storm@s.whatsapp.net' WHERE device_id = $1`, deviceID)
	for range 34 {
		if err := d.SetStatus(t.Context(), deviceID, StatusChange{Status: policy.Connected, AutoConnect: &on}); err != nil {
			t.Fatal(err)
		}
	}
	// A drop is not a connection.
	if err := d.SetStatus(t.Context(), deviceID, StatusChange{Status: policy.Disconnected, Reason: "x"}); err != nil {
		t.Fatal(err)
	}
	if n := one[int](t, d, `SELECT cardinality(recent_connections) FROM device_whatsapp WHERE device_id = $1`, deviceID); n != 32 {
		t.Errorf("it keeps %d connections", n)
	}
	// One from long ago is not read back.
	exec(t, d, `UPDATE device_whatsapp SET recent_connections[32] = now() - interval '2 hours' WHERE device_id = $1`, deviceID)
	resumable, err := d.DevicesToResume(t.Context(), time.Now().Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	for _, device := range resumable {
		if device.ID != deviceID {
			continue
		}
		if len(device.RecentConnections) != 31 {
			t.Errorf("%d recent connections", len(device.RecentConnections))
		}
		for i := 1; i < len(device.RecentConnections); i++ {
			if device.RecentConnections[i].Before(device.RecentConnections[i-1]) {
				t.Error("not oldest first")
			}
		}
		return
	}
	t.Fatal("not resumable")
}
