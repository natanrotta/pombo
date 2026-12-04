package db

import (
	"testing"
	"time"
)

func change(kind, waID string, outbound bool, text string, at time.Time) MessageChange {
	return MessageChange{ChatJID: "1@lid", WaID: waID, Outbound: outbound, Kind: kind, Text: text, At: at}
}

func TestTheAuthorDeletesForEveryone(t *testing.T) {
	d, deviceID := testDB(t)
	at := time.Now().UTC().Truncate(time.Second)
	photo := inbound("P", "1@lid", "")
	photo.Type, photo.HasMedia, photo.MediaMime = "image", true, "image/jpeg"
	photo.Content = `{"text":"legenda","media":{"mimeType":"image/jpeg"}}`
	if err := d.SaveMessage(t.Context(), deviceID, photo); err != nil {
		t.Fatal(err)
	}

	// A change aimed at one of ours does not reach the person's message.
	if err := d.ApplyChange(t.Context(), deviceID, change(ChangeDeleted, "P", true, "", at)); err != nil {
		t.Fatal(err)
	}
	if one[bool](t, d, `SELECT deleted_at IS NOT NULL FROM message WHERE device_id = $1`, deviceID) {
		t.Fatal("our revoke deleted the person's message")
	}

	for range 2 { // and a redelivery changes nothing
		if err := d.ApplyChange(t.Context(), deviceID, change(ChangeDeleted, "P", false, "", at)); err != nil {
			t.Fatal(err)
		}
	}
	if !one[bool](t, d, `
		SELECT content = '{}' AND content_type = 'system' AND NOT has_media AND raw IS NULL
			AND deleted_scope = 'EVERYONE' AND deleted_at = $2
		FROM message WHERE device_id = $1`, deviceID, at) {
		t.Error("the message still says what it said")
	}
	if !one[bool](t, d, `
		SELECT count(*) = 1 AND bool_and(e.payload->>'messageId' = m.id
			AND e.payload->>'change' = 'deleted' AND e.payload->>'chatJid' = '1@lid'
			AND e.payload->>'messageType' = 'image')
		FROM device_event e JOIN message m ON m.device_id = e.device_id
		WHERE e.device_id = $1 AND e.type = 'message.updated'`, deviceID) {
		t.Error("not one event for the delete")
	}

	// A revoke of a message that is not here is acknowledged, and is nothing.
	if err := d.ApplyChange(t.Context(), deviceID, change(ChangeDeleted, "NONE", false, "", at)); err != nil {
		t.Fatal(err)
	}
}

func TestOurRevokeCompletesItsSend(t *testing.T) {
	d, deviceID := testDB(t)
	at := time.Now().UTC().Truncate(time.Second)
	ours := inbound("M1", "1@lid", "")
	ours.FromMe = true
	if err := d.SaveMessage(t.Context(), deviceID, ours); err != nil {
		t.Fatal(err)
	}
	// The person's message with the same id is not ours to delete.
	if err := d.SaveMessage(t.Context(), deviceID, inbound("M1", "2@lid", "")); err != nil {
		t.Fatal(err)
	}
	ours.ID = one[string](t, d, `SELECT id FROM message WHERE device_id = $1 AND type = 'OUTBOUND'`, deviceID)
	stored, err := d.FindMessage(t.Context(), deviceID, ours.ID)
	if err != nil || !stored.Outbound || stored.Deleted || stored.Raw == "" || stored.ChatJID != "1@lid" {
		t.Fatalf("before: %+v, %v", stored, err)
	}

	id := enqueue(t, d, deviceID, "1@lid", false, 0)
	exec(t, d, `UPDATE message SET content_type = 'revoke', content = '{}' WHERE id = $1`, id)
	if _, err := d.ClaimNext(t.Context(), deviceID, "WR1"); err != nil {
		t.Fatal(err)
	}
	for range 2 { // a redelivery changes nothing
		if err := d.CompleteRevoke(t.Context(), deviceID, id, MessageChange{ChatJID: "1@lid", WaID: "M1", At: at}); err != nil {
			t.Fatal(err)
		}
	}
	if status(t, d, id) != "SERVER_ACK" {
		t.Errorf("the send is %s", status(t, d, id))
	}
	if !one[bool](t, d, `
		SELECT content = '{}' AND content_type = 'system' AND raw IS NULL
			AND deleted_scope = 'EVERYONE' AND deleted_at = $2
		FROM message WHERE id = $1`, ours.ID, at) {
		t.Error("the message still says what it said")
	}
	if one[bool](t, d, `
		SELECT deleted_at IS NOT NULL FROM message
		WHERE device_id = $1 AND wa_message_id = 'M1' AND type = 'INBOUND'`, deviceID) {
		t.Error("the person's message was deleted")
	}
	if n := one[int](t, d, `
		SELECT count(*) FROM message WHERE device_id = $1 AND content_type <> 'revoke'`, deviceID); n != 2 {
		t.Errorf("%d messages: a revoke is not one", n)
	}
	if !one[bool](t, d, `
		SELECT count(*) = 1 AND bool_and(payload->>'messageId' = $2 AND payload->>'change' = 'deleted'
			AND payload->>'chatJid' = '1@lid' AND payload->>'messageType' = 'text'
			AND payload->>'outboxId' = $3)
		FROM device_event WHERE device_id = $1 AND type = 'message.updated'`, deviceID, ours.ID, id) {
		t.Error("not one event for the delete")
	}
	stored, err = d.FindMessage(t.Context(), deviceID, ours.ID)
	if err != nil || !stored.Deleted || stored.Raw != "" {
		t.Errorf("after: %+v, %v", stored, err)
	}
}

func TestTheAuthorEditsTheText(t *testing.T) {
	d, deviceID := testDB(t)
	at := time.Now().UTC().Truncate(time.Second)
	message := inbound("E", "1@lid", "")
	message.Content = `{"text":"oi","quotedWaMessageId":"Q"}`
	if err := d.SaveMessage(t.Context(), deviceID, message); err != nil {
		t.Fatal(err)
	}

	edit := func(text string, after time.Duration) {
		t.Helper()
		if err := d.ApplyChange(t.Context(), deviceID, change(ChangeEdited, "E", false, text, at.Add(after))); err != nil {
			t.Fatal(err)
		}
	}
	edit("olá", 2*time.Second)
	edit("oi?", time.Second) // older: arrived late
	edit("olá", 2*time.Second)

	if !one[bool](t, d, `
		SELECT content::jsonb = '{"text":"olá","quotedWaMessageId":"Q"}'::jsonb AND edited_at = $2
		FROM message WHERE device_id = $1`, deviceID, at.Add(2*time.Second)) {
		t.Error("the newest text did not win, or the rest of the content was lost")
	}
	if n := one[int](t, d, `
		SELECT count(*) FROM device_event
		WHERE device_id = $1 AND type = 'message.updated' AND payload->>'change' = 'edited'`, deviceID); n != 1 {
		t.Errorf("%d events for one edit", n)
	}
	if got := one[string](t, d, `SELECT (last_message->>'content')::jsonb->>'text' FROM chat WHERE device_id = $1`, deviceID); got != "olá" {
		t.Errorf("the chat still shows %q", got)
	}
}

func TestAGroupMemberChangesOnlyTheirOwn(t *testing.T) {
	d, deviceID := testDB(t)
	at := time.Now().UTC().Truncate(time.Second)
	for waID, sender := range map[string]string{"ANA": "ana@lid", "BIA": "bia@lid"} {
		message := inbound(waID, "g@g.us", "")
		message.Chat.IsGroup, message.SenderJID = true, sender
		if err := d.SaveMessage(t.Context(), deviceID, message); err != nil {
			t.Fatal(err)
		}
	}
	byAna := func(kind, waID string) {
		t.Helper()
		c := MessageChange{ChatJID: "g@g.us", WaID: waID, Authors: []string{"5511@s.whatsapp.net", "ana@lid"},
			Kind: kind, Text: "trocado", At: at}
		if err := d.ApplyChange(t.Context(), deviceID, c); err != nil {
			t.Fatal(err)
		}
	}
	byAna(ChangeEdited, "BIA")
	byAna(ChangeDeleted, "BIA")
	if !one[bool](t, d, `
		SELECT deleted_at IS NULL AND edited_at IS NULL FROM message
		WHERE device_id = $1 AND wa_message_id = 'BIA'`, deviceID) {
		t.Fatal("Ana changed Bia's message")
	}
	byAna(ChangeDeleted, "ANA")
	if !one[bool](t, d, `
		SELECT deleted_at IS NOT NULL FROM message
		WHERE device_id = $1 AND wa_message_id = 'ANA'`, deviceID) {
		t.Error("Ana could not delete her own message")
	}
}

func TestAChangedPhotoIsFetchedAgain(t *testing.T) {
	d, deviceID := testDB(t)
	if err := d.SaveMessage(t.Context(), deviceID, inbound("A", "1@lid", "")); err != nil {
		t.Fatal(err)
	}
	exec(t, d, `UPDATE chat SET avatar_checked_at = now() WHERE device_id = $1`, deviceID)

	if err := d.RecheckAvatar(t.Context(), deviceID, "2@lid"); err != nil {
		t.Fatal(err)
	}
	if one[bool](t, d, `SELECT avatar_checked_at IS NULL FROM chat WHERE device_id = $1`, deviceID) {
		t.Fatal("another chat's photo was marked")
	}
	if err := d.RecheckAvatar(t.Context(), deviceID, "1@lid"); err != nil {
		t.Fatal(err)
	}
	if !one[bool](t, d, `SELECT avatar_checked_at IS NULL FROM chat WHERE device_id = $1`, deviceID) {
		t.Error("the photo is not fetched again")
	}
}
