package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/proto"

	"pingo/connector/internal/crypt"
	"pingo/connector/internal/db"
	"pingo/connector/internal/wa"
)

func TestAnUnknownCommandStartsNothing(t *testing.T) {
	for _, args := range [][]string{
		{"convert-contents"}, {"--apply"}, {"convert-content", "apply"}, {"convert-content", "--apply", "x"}, {""},
	} {
		err := runCommand(args, &bytes.Buffer{})
		if err == nil || !strings.HasPrefix(err.Error(), "usage:") {
			t.Errorf("%q: %v", args, err)
		}
	}
}

// It runs on the whole database, which must be disposable.
func TestConvertContent(t *testing.T) {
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
	key := func(b byte) string { return base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{b}, 32)) }
	box, err := crypt.New(key(1))
	must(err)
	dsn, err := db.DSN(databaseURL, "")
	must(err)
	conn, err := pgx.Connect(ctx, dsn)
	must(err)
	account, device, official := uuid.NewString(), uuid.NewString(), uuid.NewString()
	chat, officialChat, event := uuid.NewString(), uuid.NewString(), uuid.NewString()
	t.Cleanup(func() {
		_, _ = conn.Exec(context.Background(), `DELETE FROM account WHERE id = $1`, account)
		_, _ = conn.Exec(context.Background(), `DELETE FROM whatsapp_official_webhook_event WHERE id = $1`, event)
		_ = conn.Close(context.Background())
	})
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := conn.Exec(ctx, sql, args...)
		must(err)
	}
	seal := func(context, plain string) string {
		t.Helper()
		sealed, err := box.Seal(context, []byte(plain))
		must(err)
		return sealed
	}
	protobuf, err := proto.Marshal(&waE2E.Message{Conversation: new("segredo")})
	must(err)

	exec(`INSERT INTO account (id, name, updated_at) VALUES ($1, 'convert test', now())`, account)
	exec(`
		INSERT INTO device (id, account_id, type, name, signing_secret, updated_at) VALUES
			($1, $3, 'WHATSAPP', 'one', 's', now()), ($2, $3, 'WHATSAPP_OFFICIAL', 'two', 's', now())`,
		device, official, account)
	exec(`INSERT INTO device_whatsapp (device_id) VALUES ($1)`, device)
	secret := seal(device+":receive-secret", "whsec_x")
	exec(`INSERT INTO device_webhook (device_id, hook, secret_encrypted) VALUES ($1, 'onReceive', $2)`, device, secret)
	exec(`INSERT INTO chat (id, account_id, device_id, jid) VALUES ($1, $2, $3, 'a@lid')`, chat, account, device)
	exec(`
		INSERT INTO chat (id, account_id, device_id, type, phone)
		VALUES ($1, $2, $3, 'WHATSAPP_OFFICIAL', '5511')`, officialChat, account, official)
	message := func(device, chat, content, raw string) {
		t.Helper()
		exec(`
			INSERT INTO message (id, account_id, device_id, chat_id, type, content_type, content, raw,
				wa_message_id, occurred_at, updated_at)
			VALUES ($1, $2, $3, $4, 'INBOUND', 'text', $5, $6, $1, now(), '2026-01-01')`,
			"m-"+chat, account, device, chat, seal(device, content), seal(device, raw))
	}
	message(device, chat, `{"text":"segredo"}`, string(protobuf))
	message(official, officialChat, `{"text":"oficial"}`, `{"type":"text"}`)
	exec(`
		INSERT INTO outbox_message (id, device_id, idempotency_key, request_hash, to_jid, type, content, expires_at, updated_at)
		VALUES ($1, $1, 'k', 'h', 'a@lid', 'text', $2, now(), '2026-01-01')`, device, seal(device, `{"text":"fila"}`))
	exec(`
		INSERT INTO webhook_delivery (id, device_id, event_seq, event_type, hook, payload, updated_at)
		VALUES ($1, $1, 1, 'message.received', 'onReceive', $2, '2026-01-01')`, device, seal(device, `{"seq":1}`))
	exec(`INSERT INTO whatsapp_official_webhook_event (id, body_sha256, payload) VALUES ($1, $1, $2)`,
		event, seal("official-webhook:"+event, `{"object":"x"}`))

	// Every value, in the same order, and how many rows have another updated_at.
	read := func() (values []string) {
		t.Helper()
		must(conn.QueryRow(ctx, `
			SELECT ARRAY[
				(SELECT content FROM message WHERE chat_id = $1), (SELECT raw FROM message WHERE chat_id = $1),
				(SELECT content FROM message WHERE chat_id = $2), (SELECT raw FROM message WHERE chat_id = $2),
				(SELECT content FROM outbox_message WHERE id = $3),
				(SELECT payload FROM webhook_delivery WHERE id = $3),
				(SELECT payload FROM whatsapp_official_webhook_event WHERE id = $4),
				(SELECT last_message->>'content' FROM chat WHERE id = $1),
				(SELECT secret_encrypted FROM device_webhook WHERE device_id = $3),
				(SELECT count(*)::text FROM (
					SELECT updated_at FROM message WHERE account_id = $5
					UNION ALL SELECT updated_at FROM outbox_message WHERE id = $3
					UNION ALL SELECT updated_at FROM webhook_delivery WHERE id = $3
				) t WHERE updated_at <> '2026-01-01')]`,
			chat, officialChat, device, event, account).Scan(&values))
		return values
	}
	run := func(key string, args ...string) (string, error) {
		t.Helper()
		t.Setenv("DATABASE_URL", databaseURL)
		t.Setenv("MESSAGE_ENCRYPTION_KEY", key)
		var out bytes.Buffer
		err := runCommand(append([]string{convertCommand}, args...), &out)
		text := out.String()
		if err != nil {
			text += err.Error()
		}
		for _, private := range []string{"segredo", "oficial", "fila", key, device, chat, "v1."} {
			if private != "" && strings.Contains(text, private) {
				t.Errorf("the output has %q: %s", private, text)
			}
		}
		return text, err
	}
	same := func(want []string) {
		t.Helper()
		if got := read(); strings.Join(got, "|") != strings.Join(want, "|") {
			t.Fatalf("got  %q\nwant %q", got, want)
		}
	}

	before := read()
	if _, err := run(""); err == nil {
		t.Error("ran without a key")
	}
	if out, err := run(key(1)); err != nil || !strings.Contains(out, "Nothing was changed") {
		t.Errorf("count: %s, %v", out, err)
	}
	same(before)
	if out, err := run(key(2), "--apply"); err == nil || !strings.Contains(out, "were not changed") {
		t.Errorf("another key: %s, %v", out, err)
	}
	same(before)

	lock, err := db.AcquireLock(ctx, databaseURL, 0)
	must(err)
	if out, err := run(key(1), "--apply"); err == nil || !strings.Contains(out, "stop the connector first") {
		t.Errorf("with a connector: %s, %v", out, err)
	}
	lock.Release(ctx)
	same(before)

	if out, err := run(key(1), "--apply"); err != nil {
		t.Fatalf("apply: %s", out)
	}
	raw := read()[1]
	if decoded, err := wa.DecodeRaw(raw); err != nil || decoded.GetConversation() != "segredo" || raw[0] != '{' {
		t.Errorf("raw: %q, %v", raw, err)
	}
	want := []string{
		`{"text":"segredo"}`, raw, `{"text":"oficial"}`, `{"type":"text"}`, `{"text":"fila"}`,
		`{"seq":1}`, `{"object":"x"}`, `{"text":"segredo"}`, secret, "0",
	}
	same(want)
	if out, err := run(key(1), "--apply"); err != nil || !strings.Contains(out, "message.raw: 0 converted, 0 unreadable") {
		t.Errorf("again: %s, %v", out, err)
	}
	same(want)
}
