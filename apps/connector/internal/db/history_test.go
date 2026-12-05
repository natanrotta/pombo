package db

import (
	"context"
	"encoding/json"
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
	progress := func() (open bool, done *int) {
		if err := d.pool.QueryRow(ctx, `
			SELECT sync_history, history_progress FROM device_whatsapp WHERE device_id = $1`,
			deviceID).Scan(&open, &done); err != nil {
			t.Fatal(err)
		}
		return
	}
	if err := d.HistoryProgress(ctx, deviceID, 30); err != nil {
		t.Fatal(err)
	}
	if _, done := progress(); done != nil {
		t.Fatalf("without sync_history it recorded %d", *done)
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
	if open, done := progress(); !open || done == nil || *done != 60 {
		t.Errorf("open %v at %v", open, done)
	}
	if err := d.HistoryProgress(ctx, deviceID, 140); err != nil {
		t.Fatal(err)
	}
	if open, done := progress(); open || done == nil || *done != 100 {
		t.Errorf("at the end: open %v at %v", open, done)
	}
	if syncs, _ := d.SyncsHistory(ctx, deviceID); syncs {
		t.Error("a finished import still stores history")
	}
}

func TestThePairingProgressGoesLive(t *testing.T) {
	d, deviceID := testDB(t)
	conn, err := d.pool.Acquire(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Hijack().Close(context.Background()) }()
	if _, err := conn.Exec(t.Context(), `LISTEN live_events`); err != nil {
		t.Fatal(err)
	}
	received := func() map[string]any {
		ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
		defer cancel()
		notification, err := conn.Conn().WaitForNotification(ctx)
		if err != nil {
			return nil
		}
		var notice map[string]any
		if err := json.Unmarshal([]byte(notification.Payload), &notice); err != nil {
			t.Fatal(err)
		}
		return notice
	}
	exec(t, d, `UPDATE device_whatsapp SET sync_history = true WHERE device_id = $1`, deviceID)
	for _, step := range []struct {
		percent uint32
		status  string
	}{{40, "RUNNING"}, {100, "DONE"}} {
		if err := d.HistoryProgress(t.Context(), deviceID, step.percent); err != nil {
			t.Fatal(err)
		}
		notice := received()
		s, _ := notice["s"].(map[string]any)
		if notice["t"] != "history_sync.progress" || notice["d"] != deviceID || notice["a"] == nil ||
			s["id"] != deviceID || s["status"] != step.status || s["done"] != float64(step.percent) || s["total"] != float64(100) {
			t.Errorf("at %d: %v", step.percent, notice)
		}
	}
	// Closed: nothing more is told.
	if err := d.HistoryProgress(t.Context(), deviceID, 100); err != nil {
		t.Fatal(err)
	}
	if notice := received(); notice != nil {
		t.Errorf("a closed import was told again: %v", notice)
	}
}

func TestThePairingImportHappensOnceAndACancelSticks(t *testing.T) {
	d, deviceID := testDB(t)
	ctx := context.Background()
	exec(t, d, `UPDATE device_whatsapp SET sync_history = true WHERE device_id = $1`, deviceID)
	if err := d.HistoryProgress(ctx, deviceID, 20); err != nil {
		t.Fatal(err)
	}
	// The user cancels it from the dashboard, or starts a "sync now".
	exec(t, d, `UPDATE device_whatsapp SET sync_history = false WHERE device_id = $1`, deviceID)
	if syncs, err := d.SyncsHistory(ctx, deviceID); err != nil || syncs {
		t.Errorf("a canceled import still stores history: %v, %v", syncs, err)
	}
	if err := d.HistoryProgress(ctx, deviceID, 40); err != nil {
		t.Fatal(err)
	}
	if n := one[int](t, d, `SELECT history_progress FROM device_whatsapp WHERE device_id = $1`, deviceID); n != 20 {
		t.Errorf("the next chunk moved a canceled import to %d", n)
	}
	if syncs, _ := d.SyncsHistory(ctx, deviceID); syncs {
		t.Error("the next chunk reopened the import")
	}
}
