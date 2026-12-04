package db

import (
	"context"
	"testing"
	"time"
)

func TestTheHistoryIsStoredReadQuietlyAndOnce(t *testing.T) {
	d, deviceID := testDB(t)
	ctx := context.Background()
	chat := Chat{JID: "77@lid", Name: "Ana"}
	old := time.Now().Add(-48 * time.Hour)
	received := inbound("H1", chat.JID, "")
	received.SentAt = old
	ours := inbound("H2", chat.JID, "")
	ours.FromMe, ours.SentAt, ours.HistoryStatus = true, old.Add(time.Minute), OutboxRead

	for range 2 { // a redelivered blob changes nothing
		if err := d.SaveHistory(ctx, deviceID, chat, []Message{received, ours}); err != nil {
			t.Fatal(err)
		}
	}
	if n := one[int](t, d, `SELECT count(*) FROM message WHERE device_id = $1`, deviceID); n != 2 {
		t.Fatalf("%d messages", n)
	}
	if n := one[int](t, d, `SELECT unread_count FROM chat WHERE device_id = $1`, deviceID); n != 0 {
		t.Errorf("the history counted %d unread", n)
	}
	if one[bool](t, d, `SELECT read_at IS NULL FROM message WHERE wa_message_id = 'H1' AND device_id = $1`, deviceID) {
		t.Error("a received message of the history is unread")
	}
	if s := messageStatusOf(t, d, deviceID, "H2"); s != "READ" {
		t.Errorf("our message of the history is %s", s)
	}
	// No event: no webhook for what is not news.
	if n := one[int](t, d, `SELECT count(*) FROM device_event WHERE device_id = $1`, deviceID); n != 0 {
		t.Errorf("%d events", n)
	}
}

func TestTheOldestStoredMessageAnchorsARequest(t *testing.T) {
	d, deviceID := testDB(t)
	ctx := context.Background()
	if _, err := d.OldestMessage(ctx, deviceID, "77@lid"); err != ErrNotFound {
		t.Fatalf("a chat without messages: %v", err)
	}
	newer := inbound("N", "77@lid", "")
	older := inbound("O", "77@lid", "")
	older.FromMe, older.SentAt = true, newer.SentAt.Add(-time.Hour)
	if err := d.SaveHistory(ctx, deviceID, newer.Chat, []Message{newer, older}); err != nil {
		t.Fatal(err)
	}
	oldest, err := d.OldestMessage(ctx, deviceID, "77@lid")
	// The column keeps milliseconds, and Postgres rounds to them.
	if err != nil || oldest.WaID != "O" || !oldest.FromMe || oldest.At.Sub(older.SentAt).Abs() > time.Millisecond {
		t.Errorf("%+v, %v", oldest, err)
	}
}

func TestThePairingImportReportsItsProgressOnlyWhenAskedFor(t *testing.T) {
	d, deviceID := testDB(t)
	ctx := context.Background()
	count := func() int {
		return one[int](t, d, `SELECT count(*) FROM history_sync WHERE device_id = $1`, deviceID)
	}
	if err := d.HistoryProgress(ctx, deviceID, 30); err != nil || count() != 0 {
		t.Fatalf("without sync_history: %d rows, %v", count(), err)
	}
	if syncs, err := d.SyncsHistory(ctx, deviceID); err != nil || syncs {
		t.Fatalf("%v, %v", syncs, err)
	}

	exec(t, d, `UPDATE device_whatsapp SET sync_history = true WHERE device_id = $1`, deviceID)
	if syncs, _ := d.SyncsHistory(ctx, deviceID); !syncs {
		t.Fatal("sync_history is not read")
	}
	for _, percent := range []uint32{30, 20, 60} {
		if err := d.HistoryProgress(ctx, deviceID, percent); err != nil {
			t.Fatal(err)
		}
	}
	row := func() (status string, done int) {
		err := d.pool.QueryRow(ctx, `
			SELECT status::text, done FROM history_sync WHERE device_id = $1 AND trigger = 'PAIRING'`,
			deviceID).Scan(&status, &done)
		if err != nil {
			t.Fatal(err)
		}
		return
	}
	if status, done := row(); count() != 1 || status != "RUNNING" || done != 60 {
		t.Errorf("%d rows, %s at %d", count(), status, done)
	}
	if err := d.HistoryProgress(ctx, deviceID, 100); err != nil {
		t.Fatal(err)
	}
	if status, done := row(); status != "DONE" || done != 100 {
		t.Errorf("%s at %d", status, done)
	}
}

func TestThePairingImportGivesWayToAManualOne(t *testing.T) {
	d, deviceID := testDB(t)
	exec(t, d, `UPDATE device_whatsapp SET sync_history = true WHERE device_id = $1`, deviceID)
	exec(t, d, `
		INSERT INTO history_sync (id, account_id, device_id, trigger, status, updated_at)
		SELECT gen_random_uuid(), account_id, id, 'MANUAL', 'RUNNING', now() FROM device WHERE id = $1`, deviceID)
	if err := d.HistoryProgress(context.Background(), deviceID, 40); err != nil {
		t.Fatal(err)
	}
	if n := one[int](t, d, `SELECT count(*) FROM history_sync WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d imports", n)
	}
}

func TestThePairingImportHappensOnceAndACancelSticks(t *testing.T) {
	d, deviceID := testDB(t)
	ctx := context.Background()
	exec(t, d, `UPDATE device_whatsapp SET sync_history = true WHERE device_id = $1`, deviceID)
	if err := d.HistoryProgress(ctx, deviceID, 20); err != nil {
		t.Fatal(err)
	}
	// The user cancels it from the dashboard.
	exec(t, d, `UPDATE history_sync SET status = 'CANCELED' WHERE device_id = $1`, deviceID)
	if syncs, err := d.SyncsHistory(ctx, deviceID); err != nil || syncs {
		t.Errorf("a canceled import still stores history: %v, %v", syncs, err)
	}
	if err := d.HistoryProgress(ctx, deviceID, 40); err != nil {
		t.Fatal(err)
	}
	if n := one[int](t, d, `SELECT count(*) FROM history_sync WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("the next chunk re-created the import: %d rows", n)
	}

	// One that finished is not started again by a later history event.
	exec(t, d, `UPDATE history_sync SET status = 'DONE' WHERE device_id = $1`, deviceID)
	if err := d.HistoryProgress(ctx, deviceID, 10); err != nil {
		t.Fatal(err)
	}
	if n := one[int](t, d, `SELECT count(*) FROM history_sync WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("a reconnect started a second import: %d rows", n)
	}
	if syncs, _ := d.SyncsHistory(ctx, deviceID); syncs {
		t.Error("a finished import still stores history")
	}
}
