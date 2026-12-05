package db

import (
	"testing"
	"time"
)

// reaction is one that arrived, with WhatsApp's id of the reaction itself.
func reaction(waID, chatJID, phone, target, reactor, emoji string, at time.Time) Reaction {
	return Reaction{
		Chat: Chat{JID: chatJID, Phone: phone}, WaID: waID, TargetWaID: target, Reactor: reactor,
		SenderJID: reactor, SenderName: "Ana", Emoji: emoji, At: at,
	}
}

// shownReactions is what each message shows: the newest reaction row of each
// side, as `target=emoji`, in the order of the targets.
func shownReactions(t *testing.T, d *DB, deviceID string) string {
	t.Helper()
	return one[string](t, d, `
		SELECT coalesce(string_agg(target || '=' || emoji, ',' ORDER BY target, side), '')
		FROM (
			SELECT DISTINCT ON (chat_id, target_wa_message_id, type)
				target_wa_message_id AS target, type::text AS side,
				content::jsonb->'reaction'->>'emoji' AS emoji
			FROM message
			WHERE device_id = $1 AND content_type = 'reaction'
			  AND (status IS NULL OR status NOT IN ('PENDING', 'SENDING', 'FAILED', 'UNCERTAIN'))
			ORDER BY chat_id, target_wa_message_id, type, occurred_at DESC, created_at DESC, id DESC
		) newest`, deviceID)
}

func TestAReactionIsNotAMessageAndTheNewestWins(t *testing.T) {
	d, deviceID := testDB(t)
	start := time.Now().UTC().Truncate(time.Second)
	target := inbound("T", "1@lid", "")
	target.SentAt = start
	if err := d.SaveMessage(t.Context(), deviceID, target); err != nil {
		t.Fatal(err)
	}
	save := func(waID, emoji string, after time.Duration) {
		t.Helper()
		if err := d.SaveReaction(t.Context(), deviceID,
			reaction(waID, "1@lid", "", "T", "1@lid", emoji, start.Add(after))); err != nil {
			t.Fatal(err)
		}
	}

	save("R2", "❤️", 2*time.Second)
	save("R1", "👍", time.Second)    // older: arrived late
	save("R2", "❤️", 2*time.Second) // redelivered
	if got := shownReactions(t, d, deviceID); got != "T=❤️" {
		t.Errorf("the message shows %q", got)
	}
	if n := one[int](t, d, `
		SELECT count(*) FROM message WHERE device_id = $1 AND content_type <> 'reaction'`, deviceID); n != 1 {
		t.Errorf("%d messages: a reaction became one", n)
	}
	// Each one that arrived is a row of its own, linked to its message; a
	// redelivery is none.
	if n := one[int](t, d, `
		SELECT count(*) FROM message r JOIN message m ON m.id = r.reply_to_message_id
		WHERE r.device_id = $1 AND r.content_type = 'reaction' AND r.type = 'INBOUND'
		  AND r.status IS NULL AND m.wa_message_id = 'T'`, deviceID); n != 2 {
		t.Errorf("%d reaction rows", n)
	}
	var newest string
	var lastAt time.Time
	var unread int
	if err := d.pool.QueryRow(t.Context(), `
		SELECT last_message->>'contentType', last_message_at, unread_count FROM chat WHERE device_id = $1`,
		deviceID).Scan(&newest, &lastAt, &unread); err != nil || newest != "text" ||
		!lastAt.Equal(start.Add(2*time.Second)) || unread != 1 {
		t.Errorf("chat preview %q, moved to %s, %d unread, %v", newest, lastAt, unread, err)
	}
	if !one[bool](t, d, `
		SELECT e.payload->>'messageId' = m.id AND e.payload->>'chatId' = m.chat_id
			AND e.payload->>'targetWaMessageId' = 'T' AND e.payload->>'sender' = '1@lid'
			AND (e.payload->>'fromMe')::boolean = false
		FROM device_event e JOIN message m ON m.device_id = e.device_id AND m.wa_message_id = 'T'
		WHERE e.device_id = $1 AND e.type = 'message.reaction'`, deviceID) {
		t.Error("the event does not point to the message")
	}

	save("R0", "", time.Second) // an older removal changes nothing
	save("R3", "", 3*time.Second)
	save("R3", "", 3*time.Second)
	if got := shownReactions(t, d, deviceID); got != "T=" {
		t.Errorf("the removal left %q", got)
	}
	if got := one[string](t, d, `
		SELECT string_agg(payload->>'emoji', ',' ORDER BY seq) FROM device_event
		WHERE device_id = $1 AND type = 'message.reaction'`, deviceID); got != "❤️," {
		t.Errorf("events %q: one per change", got)
	}
	// The removal is a row too: the add it removed, redelivered late, or
	// another one from before it, stays removed.
	save("R2", "❤️", 2*time.Second)
	save("R2b", "❤️", 2*time.Second)
	if got := shownReactions(t, d, deviceID); got != "T=" {
		t.Errorf("a stale add brought back %q", got)
	}
}

func TestReactionsInTheSameSecond(t *testing.T) {
	d, deviceID := testDB(t)
	at := time.Now().UTC().Truncate(time.Second)
	save := func(waID, target, emoji string) {
		t.Helper()
		if err := d.SaveReaction(t.Context(), deviceID,
			reaction(waID, "1@lid", "", target, "1@lid", emoji, at)); err != nil {
			t.Fatal(err)
		}
	}
	events := func() string {
		t.Helper()
		return one[string](t, d, `
			SELECT coalesce(string_agg(payload->>'targetWaMessageId' || '=' || (payload->>'emoji'), ','
				ORDER BY seq), '')
			FROM device_event WHERE device_id = $1 AND type = 'message.reaction'`, deviceID)
	}

	// Added and removed in one second: the last to arrive wins, and what
	// WhatsApp delivers again changes nothing.
	save("A1", "A", "👍")
	save("A2", "A", "")
	save("A1", "A", "👍")
	save("A2", "A", "")
	// Changed in one second: the last to arrive wins.
	save("B1", "B", "👍")
	save("B2", "B", "❤️")
	save("B2", "B", "❤️")
	// A removal of what nobody saw tells nobody; what comes after it shows.
	save("C1", "C", "")
	save("C2", "C", "🔥")
	if got := shownReactions(t, d, deviceID); got != "A=,B=❤️,C=🔥" {
		t.Errorf("the messages show %q", got)
	}
	if got := events(); got != "A=👍,A=,B=👍,B=❤️,C=🔥" {
		t.Errorf("events %q: one per change", got)
	}
}

func TestAReactionDoesNotWaitForItsMessage(t *testing.T) {
	d, deviceID := testDB(t)
	if err := d.SaveReaction(t.Context(), deviceID,
		reaction("R1", "g@g.us", "", "LATER", "2@lid", "🔥", time.Now())); err != nil {
		t.Fatal(err)
	}
	if !one[bool](t, d, `
		SELECT payload->'messageId' = 'null'::jsonb FROM device_event
		WHERE device_id = $1 AND type = 'message.reaction'`, deviceID) {
		t.Error("the event points to a message that is not stored")
	}
	if n := one[int](t, d, `
		SELECT count(*) FROM message
		WHERE device_id = $1 AND content_type = 'reaction' AND target_wa_message_id = 'LATER'
		  AND reply_to_message_id IS NULL`, deviceID); n != 1 {
		t.Errorf("%d reactions kept", n)
	}
}

func TestEachMemberOfAGroupHasTheirOwnReaction(t *testing.T) {
	d, deviceID := testDB(t)
	at := time.Now().UTC().Truncate(time.Second)
	save := func(waID, member, emoji string, after time.Duration) {
		t.Helper()
		r := reaction(waID, "g@g.us", "", "T", member, emoji, at.Add(after))
		r.Chat.IsGroup = true
		if err := d.SaveReaction(t.Context(), deviceID, r); err != nil {
			t.Fatal(err)
		}
	}
	save("R1", "2@lid", "👍", 0)
	save("R2", "3@lid", "🔥", time.Second)
	// The same emoji from another member is a change for that member.
	save("R3", "3@lid", "👍", 2*time.Second)
	// One member removes theirs: the other's stays.
	save("R4", "2@lid", "", 3*time.Second)
	if got := one[string](t, d, `
		SELECT string_agg(sender_jid || '=' || (content::jsonb->'reaction'->>'emoji'), ',' ORDER BY sender_jid)
		FROM (
			SELECT DISTINCT ON (sender_jid) sender_jid, content FROM message
			WHERE device_id = $1 AND content_type = 'reaction'
			ORDER BY sender_jid, occurred_at DESC, created_at DESC
		) newest`, deviceID); got != "2@lid=,3@lid=👍" {
		t.Errorf("the members show %q", got)
	}
	if got := one[string](t, d, `
		SELECT string_agg((payload->>'sender') || '=' || (payload->>'emoji'), ',' ORDER BY seq)
		FROM device_event WHERE device_id = $1 AND type = 'message.reaction'`, deviceID); got != "2@lid=👍,3@lid=🔥,3@lid=👍,2@lid=" {
		t.Errorf("events %q: one per change of each member", got)
	}
}

func TestOurReactionCompletesItsSend(t *testing.T) {
	d, deviceID := testDB(t)
	id := enqueue(t, d, deviceID, "a@lid", false, 0)
	exec(t, d, `UPDATE message SET content_type = 'reaction', content = '{}' WHERE id = $1`, id)
	if _, err := d.ClaimNext(t.Context(), deviceID, "WA1"); err != nil {
		t.Fatal(err)
	}
	// Still on its way: nothing shows it.
	if got := shownReactions(t, d, deviceID); got != "" {
		t.Errorf("a reaction that was not sent yet shows %q", got)
	}
	ours := Reaction{Chat: Chat{JID: "a@lid"}, TargetWaID: "T", Reactor: OwnReactor, FromMe: true, Emoji: "👍", At: time.Now()}
	if err := d.CompleteReaction(t.Context(), deviceID, id, ours); err != nil {
		t.Fatal(err)
	}
	if status(t, d, id) != "SERVER_ACK" {
		t.Errorf("the send is %s", status(t, d, id))
	}
	// Its row is the reaction: nothing else, and nothing that the chat shows.
	if got := shownReactions(t, d, deviceID); got != "T=👍" {
		t.Errorf("the message shows %q", got)
	}
	if n := one[int](t, d, `
		SELECT count(*) FROM message WHERE device_id = $1 AND (content_type <> 'reaction' OR id <> $2)`,
		deviceID, id); n != 0 {
		t.Errorf("%d other rows for a reaction", n)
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
	// The phone chat is renamed: the person's reactions keep being theirs,
	// whichever address each one came from.
	save(reaction("R1", phone, "5511", "A", phone, "👍", start))
	save(reaction("R2", "99@lid", "5511", "A", "99@lid", "❤️", start.Add(time.Second)))
	if got := shownReactions(t, d, deviceID); got != "A=❤️" {
		t.Errorf("after the rename: %q", got)
	}

	// Two chats of one person: the reactions are messages and move with the
	// others, and the older one of the phone chat loses.
	other := "77@lid"
	save(reaction("R3", other, "", "B", other, "🔥", start.Add(2*time.Second)))
	save(reaction("R4", "7711@s.whatsapp.net", "7711", "B", "7711@s.whatsapp.net", "😂", start))
	ours := reaction("R5", "7711@s.whatsapp.net", "7711", "C", OwnReactor, "🙏", start)
	ours.FromMe, ours.SenderJID, ours.SenderName = true, "", ""
	save(ours)
	if err := d.SaveMessage(t.Context(), deviceID, inbound("M", other, "7711")); err != nil {
		t.Fatal(err)
	}
	if got := one[string](t, d, `
		SELECT string_agg(target || ' ' || side || ' ' || emoji, ',' ORDER BY target)
		FROM (
			SELECT DISTINCT ON (r.target_wa_message_id, r.type)
				r.target_wa_message_id AS target, r.type::text AS side,
				r.content::jsonb->'reaction'->>'emoji' AS emoji
			FROM message r JOIN chat c ON c.id = r.chat_id
			WHERE r.device_id = $1 AND c.jid = $2 AND r.content_type = 'reaction'
			ORDER BY r.target_wa_message_id, r.type, r.occurred_at DESC, r.created_at DESC
		) newest`, deviceID, other); got != "B INBOUND 🔥,C OUTBOUND 🙏" {
		t.Errorf("after the merge: %q", got)
	}
	if n := one[int](t, d, `SELECT count(*) FROM chat WHERE device_id = $1 AND jid LIKE '7711@%'`, deviceID); n != 0 {
		t.Errorf("%d chats of the phone left", n)
	}
}
