package db

import (
	"errors"
	"fmt"
	"strings"
	"testing"
)

func TestConvertContentGoesThroughEveryBatch(t *testing.T) {
	d, deviceID := testDB(t)
	const total, broken = 2*convertBatch + 1, 3
	exec(t, d, `
		INSERT INTO outbox_message (id, device_id, idempotency_key, request_hash, to_jid, type, content, expires_at, updated_at)
		SELECT $1 || n, $1, n::text, 'h', 'a@lid', 'text', 'v1.' || n, now(), '2026-01-01'
		FROM generate_series(1, $2::int) n`, deviceID, total)
	exec(t, d, `
		INSERT INTO outbox_message (id, device_id, idempotency_key, request_hash, to_jid, type, content, expires_at, updated_at)
		VALUES ($1 || 'clear', $1, 'clear', 'h', 'a@lid', 'text', '{"text":"v1."}', now(), now())`, deviceID)

	open := func(value SealedValue) (string, error) {
		if value.Context != deviceID {
			return "", fmt.Errorf("opened with %q", value.Context)
		}
		switch value.Value {
		case "v1.1":
			return "", errors.New("another key")
		case "v1.500":
			return "a\x00b", nil // no text column can have it
		case "v1.700":
			return "a\xffb", nil
		}
		return `{"n":"` + strings.TrimPrefix(value.Value, "v1.") + `"}`, nil
	}
	sealed := func() int {
		return one[int](t, d, `SELECT count(*) FROM outbox_message WHERE device_id = $1 AND content LIKE 'v1.%'`, deviceID)
	}
	for _, run := range []struct {
		apply                   bool
		found, unreadable, left int
	}{
		{false, total, broken, total},
		{true, total, broken, broken},
		{true, broken, broken, broken},
	} {
		conversions, err := d.ConvertContent(t.Context(), open, run.apply)
		if err != nil {
			t.Fatal(err)
		}
		var got Conversion
		for _, c := range conversions {
			if c.Column == "outbox_message.content" {
				got = c
			}
		}
		if got.Sealed != run.found || got.Unreadable != run.unreadable || sealed() != run.left {
			t.Fatalf("apply=%v: %+v, %d left", run.apply, got, sealed())
		}
	}
	if changed := one[int](t, d, `
		SELECT count(*) FROM outbox_message
		WHERE device_id = $1 AND idempotency_key <> 'clear' AND updated_at <> '2026-01-01'`, deviceID); changed > 0 {
		t.Errorf("updated_at changed in %d rows", changed)
	}
	if content := one[string](t, d, `SELECT content FROM outbox_message WHERE id = $1 || '1001'`, deviceID); content != `{"n":"1001"}` {
		t.Errorf("content: %s", content)
	}
}

func TestConvertContentStopsWhenSomethingElseWrites(t *testing.T) {
	d, deviceID := testDB(t)
	for _, id := range []string{deviceID + "1", deviceID + "2"} {
		exec(t, d, `
			INSERT INTO outbox_message (id, device_id, idempotency_key, request_hash, to_jid, type, content, expires_at, updated_at)
			VALUES ($1, $2, $1, 'h', 'a@lid', 'text', 'v1.x', now(), now())`, id, deviceID)
	}
	open := func(SealedValue) (string, error) {
		// Another program changes the second row before its turn.
		exec(t, d, `UPDATE outbox_message SET content = '{"new":1}' WHERE id = $1`, deviceID+"2")
		return "{}", nil
	}
	if _, err := d.ConvertContent(t.Context(), open, true); !errors.Is(err, errStillWritten) {
		t.Fatalf("got %v", err)
	}
	// Its batch is undone, and the other program's value stays.
	for id, want := range map[string]string{deviceID + "1": "v1.x", deviceID + "2": `{"new":1}`} {
		if got := one[string](t, d, `SELECT content FROM outbox_message WHERE id = $1`, id); got != want {
			t.Errorf("%s: %s", id, got)
		}
	}
}
