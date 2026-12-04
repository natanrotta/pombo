package db

import (
	"errors"
	"fmt"
	"strings"
	"testing"
)

// sealedMessages gives the device the chat its messages are in.
func sealedMessages(t *testing.T, d *DB, deviceID string) {
	t.Helper()
	exec(t, d, `
		INSERT INTO chat (account_id, device_id, jid, updated_at)
		SELECT account_id, id, 'a@lid', now() FROM device WHERE id = $1`, deviceID)
}

func TestConvertContentGoesThroughEveryBatch(t *testing.T) {
	d, deviceID := testDB(t)
	const total, broken = 2*convertBatch + 1, 3
	sealedMessages(t, d, deviceID)
	exec(t, d, `
		INSERT INTO message (id, account_id, device_id, chat_id, type, content_type, content,
			wa_message_id, occurred_at, updated_at)
		SELECT $1 || n, c.account_id, $1, c.id, 'INBOUND', 'text', 'v1.' || n, n::text, now(), '2026-01-01'
		FROM chat c, generate_series(1, $2::int) n WHERE c.device_id = $1`, deviceID, total)
	exec(t, d, `
		INSERT INTO message (id, account_id, device_id, chat_id, type, content_type, content,
			wa_message_id, occurred_at, updated_at)
		SELECT $1 || 'clear', c.account_id, $1, c.id, 'INBOUND', 'text', '{"text":"v1."}', 'clear', now(), now()
		FROM chat c WHERE c.device_id = $1`, deviceID)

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
		return one[int](t, d, `SELECT count(*) FROM message WHERE device_id = $1 AND content LIKE 'v1.%'`, deviceID)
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
			if c.Column == "message.content" {
				got = c
			}
		}
		if got.Sealed != run.found || got.Unreadable != run.unreadable || sealed() != run.left {
			t.Fatalf("apply=%v: %+v, %d left", run.apply, got, sealed())
		}
	}
	if changed := one[int](t, d, `
		SELECT count(*) FROM message
		WHERE device_id = $1 AND wa_message_id <> 'clear' AND updated_at <> '2026-01-01'`, deviceID); changed > 0 {
		t.Errorf("updated_at changed in %d rows", changed)
	}
	if content := one[string](t, d, `SELECT content FROM message WHERE id = $1 || '1001'`, deviceID); content != `{"n":"1001"}` {
		t.Errorf("content: %s", content)
	}
}

func TestConvertContentStopsWhenSomethingElseWrites(t *testing.T) {
	d, deviceID := testDB(t)
	sealedMessages(t, d, deviceID)
	for _, id := range []string{deviceID + "1", deviceID + "2"} {
		exec(t, d, `
			INSERT INTO message (id, account_id, device_id, chat_id, type, content_type, content,
				wa_message_id, occurred_at, updated_at)
			SELECT $1, c.account_id, $2, c.id, 'INBOUND', 'text', 'v1.x', $1, now(), now()
			FROM chat c WHERE c.device_id = $2`, id, deviceID)
	}
	open := func(SealedValue) (string, error) {
		// Another program changes the second row before its turn.
		exec(t, d, `UPDATE message SET content = '{"new":1}' WHERE id = $1`, deviceID+"2")
		return "{}", nil
	}
	if _, err := d.ConvertContent(t.Context(), open, true); !errors.Is(err, errStillWritten) {
		t.Fatalf("got %v", err)
	}
	// Its batch is undone, and the other program's value stays.
	for id, want := range map[string]string{deviceID + "1": "v1.x", deviceID + "2": `{"new":1}`} {
		if got := one[string](t, d, `SELECT content FROM message WHERE id = $1`, id); got != want {
			t.Errorf("%s: %s", id, got)
		}
	}
}
