package db

import (
	"testing"
	"time"
)

func reaction(chatJID, phone, target, reactor, emoji string, at time.Time) Reaction {
	return Reaction{
		Chat: Chat{JID: chatJID, Phone: phone}, TargetWaID: target, Reactor: reactor,
		SenderJID: reactor, SenderName: "Ana", Emoji: emoji, At: at,
	}
}

func TestAReactionIsNotAMessageAndTheNewestWins(t *testing.T) {
	d, deviceID := testDB(t)
	start := time.Now().UTC().Truncate(time.Second)
	target := inbound("T", "1@lid", "")
	target.SentAt = start
	if err := d.SaveMessage(t.Context(), deviceID, target); err != nil {
		t.Fatal(err)
	}
	save := func(emoji string, after time.Duration) {
		t.Helper()
		if err := d.SaveReaction(t.Context(), deviceID,
			reaction("1@lid", "", "T", "1@lid", emoji, start.Add(after))); err != nil {
			t.Fatal(err)
		}
	}
	emojis := func() string {
		t.Helper()
		return one[string](t, d, `
			SELECT coalesce(string_agg(emoji, ' '), '') FROM message_reaction
			WHERE device_id = $1 AND emoji <> ''`, deviceID)
	}

	save("❤️", 2*time.Second)
	save("👍", time.Second)    // older: arrived late
	save("❤️", 2*time.Second) // redelivered
	if got := emojis(); got != "❤️" {
		t.Errorf("stored %q", got)
	}
	if n := one[int](t, d, `SELECT count(*) FROM message WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d messages: a reaction became one", n)
	}
	var newest string
	var lastAt time.Time
	if err := d.pool.QueryRow(t.Context(), `
		SELECT last_message->>'contentType', last_message_at FROM chat WHERE device_id = $1`,
		deviceID).Scan(&newest, &lastAt); err != nil || newest != "text" || !lastAt.Equal(start.Add(2*time.Second)) {
		t.Errorf("chat preview %q, moved to %s, %v", newest, lastAt, err)
	}
	if !one[bool](t, d, `
		SELECT e.payload->>'messageId' = m.id AND e.payload->>'chatId' = m.chat_id
			AND e.payload->>'targetWaMessageId' = 'T' AND e.payload->>'sender' = '1@lid'
			AND (e.payload->>'fromMe')::boolean = false
		FROM device_event e JOIN message m ON m.device_id = e.device_id
		WHERE e.device_id = $1 AND e.type = 'message.reaction'`, deviceID) {
		t.Error("the event does not point to the message")
	}

	save("", time.Second) // an older removal changes nothing
	save("", 3*time.Second)
	save("", 3*time.Second)
	if got := emojis(); got != "" {
		t.Errorf("the removal left %q", got)
	}
	if got := one[string](t, d, `
		SELECT string_agg(payload->>'emoji', ',' ORDER BY seq) FROM device_event
		WHERE device_id = $1 AND type = 'message.reaction'`, deviceID); got != "❤️," {
		t.Errorf("events %q: one per change", got)
	}
	// The removal is a tombstone: the add it removed, redelivered late, stays
	// removed.
	save("❤️", 2*time.Second)
	if got := emojis(); got != "" {
		t.Errorf("a stale add brought back %q", got)
	}
}

func TestReactionsInTheSameSecond(t *testing.T) {
	d, deviceID := testDB(t)
	at := time.Now().UTC().Truncate(time.Second)
	save := func(target, emoji string) {
		t.Helper()
		if err := d.SaveReaction(t.Context(), deviceID,
			reaction("1@lid", "", target, "1@lid", emoji, at)); err != nil {
			t.Fatal(err)
		}
	}
	state := func() string {
		t.Helper()
		return one[string](t, d, `
			SELECT coalesce(string_agg(target_wa_message_id || '=' || emoji, ','
				ORDER BY target_wa_message_id), '')
			FROM message_reaction WHERE device_id = $1`, deviceID)
	}
	events := func() string {
		t.Helper()
		return one[string](t, d, `
			SELECT coalesce(string_agg(payload->>'targetWaMessageId' || '=' || (payload->>'emoji'), ','
				ORDER BY seq), '')
			FROM device_event WHERE device_id = $1 AND type = 'message.reaction'`, deviceID)
	}

	// Added and removed in one second: the removal wins, whatever comes after.
	save("A", "👍")
	save("A", "")
	save("A", "👍")
	save("A", "")
	// Changed in one second: the last to arrive wins.
	save("B", "👍")
	save("B", "❤️")
	save("B", "❤️")
	// A removal of what nobody saw is kept, and tells nobody.
	save("C", "")
	save("C", "🔥")
	if got := state(); got != "A=,B=❤️,C=" {
		t.Errorf("stored %q", got)
	}
	if got := events(); got != "A=👍,A=,B=👍,B=❤️" {
		t.Errorf("events %q: one per change", got)
	}
}

func TestAReactionDoesNotWaitForItsMessage(t *testing.T) {
	d, deviceID := testDB(t)
	if err := d.SaveReaction(t.Context(), deviceID,
		reaction("g@g.us", "", "LATER", "2@lid", "🔥", time.Now())); err != nil {
		t.Fatal(err)
	}
	if !one[bool](t, d, `
		SELECT payload->'messageId' = 'null'::jsonb FROM device_event
		WHERE device_id = $1 AND type = 'message.reaction'`, deviceID) {
		t.Error("the event points to a message that is not stored")
	}
	if n := one[int](t, d, `SELECT count(*) FROM message_reaction WHERE device_id = $1`, deviceID); n != 1 {
		t.Errorf("%d reactions kept", n)
	}
}

func TestOurReactionCompletesItsSend(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	exec(t, d, `UPDATE message SET content_type = 'reaction', content = '{}' WHERE id = $1`, id)
	if _, err := d.ClaimNext(t.Context(), deviceID, "WA1"); err != nil {
		t.Fatal(err)
	}
	ours := Reaction{Chat: Chat{JID: "a@lid"}, TargetWaID: "T", Reactor: OwnReactor, FromMe: true, Emoji: "👍", At: time.Now()}
	if err := d.CompleteReaction(t.Context(), deviceID, id, ours); err != nil {
		t.Fatal(err)
	}
	if status(t, d, id) != "SERVER_ACK" {
		t.Errorf("the send is %s", status(t, d, id))
	}
	// Its row only carries the send: nothing that the chat shows.
	if n := one[int](t, d, `
		SELECT count(*) FROM message WHERE device_id = $1 AND content_type <> 'reaction'`, deviceID); n != 0 {
		t.Errorf("%d messages for a reaction", n)
	}
	if n := one[int](t, d, `
		SELECT count(*) FROM device_event WHERE device_id = $1 AND type = 'message.sent'`, deviceID); n != 0 {
		t.Errorf("%d message.sent for a reaction", n)
	}
	if got := one[string](t, d, `
		SELECT concat_ws(' ', payload->>'outboxId', payload->>'fromMe', payload->'sender')
		FROM device_event WHERE device_id = $1 AND type = 'message.reaction'`, deviceID); got != id+" true null" {
		t.Errorf("event %q", got)
	}
}

func TestReactionsFollowTheChatToItsLID(t *testing.T) {
	d, deviceID := testDB(t)
	start := time.Now().UTC().Truncate(time.Second)
	phone := "5511@s.whatsapp.net"
	save := func(r Reaction) {
		t.Helper()
		if err := d.SaveReaction(t.Context(), deviceID, r); err != nil {
			t.Fatal(err)
		}
	}
	// The phone chat is renamed: the person's reactions keep being theirs.
	save(reaction(phone, "5511", "A", phone, "👍", start))
	save(reaction("99@lid", "5511", "A", "99@lid", "❤️", start.Add(time.Second)))
	if got := one[string](t, d, `
		SELECT string_agg(reactor || ' ' || emoji, ',') FROM message_reaction WHERE device_id = $1`,
		deviceID); got != "99@lid ❤️" {
		t.Errorf("after the rename: %q", got)
	}

	// Two chats of one person: the older reaction of the phone chat loses.
	other := "77@lid"
	save(reaction(other, "", "B", other, "🔥", start.Add(2*time.Second)))
	save(reaction("7711@s.whatsapp.net", "7711", "B", "7711@s.whatsapp.net", "😂", start))
	save(reaction("7711@s.whatsapp.net", "7711", "C", OwnReactor, "🙏", start))
	if err := d.SaveMessage(t.Context(), deviceID, inbound("M", other, "7711")); err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `
		SELECT string_agg(r.target_wa_message_id || ' ' || r.reactor || ' ' || r.emoji, ','
			ORDER BY r.target_wa_message_id)
		FROM message_reaction r JOIN chat c ON c.id = r.chat_id
		WHERE r.device_id = $1 AND c.jid = $2`, deviceID, other); got != "B 77@lid 🔥,C me 🙏" {
		t.Errorf("after the merge: %q", got)
	}
}
