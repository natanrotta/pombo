package db

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// OwnReactor is who reacted when it was the number itself, from the phone or
// through Pingo.
const OwnReactor = "me"

// Reaction is a reaction to a message. It is not a message of the chat: it is
// a `reaction` row of `message` that names the message it reacts to, and what
// that message shows is the newest row of each person.
type Reaction struct {
	Chat Chat
	// WaID is WhatsApp's id of the reaction itself: a redelivery stores
	// nothing. Empty for one that Pingo sent, whose row the API created.
	WaID string
	// TargetWaID is WhatsApp's id of the message it reacts to.
	TargetWaID string
	// Reactor is who reacted, the same for one person in a chat: OwnReactor,
	// the member's canonical JID in a group, or the chat's JID in a private
	// chat. In a group it is what the row keeps as its sender.
	Reactor string
	FromMe  bool
	// SenderJID is the address as it arrived; empty for ours.
	SenderJID  string
	SenderName string
	// Emoji is empty when the reaction was removed.
	Emoji string
	At    time.Time
}

type messageReaction struct {
	ChatID            string  `json:"chatId"`
	ChatJID           string  `json:"chatJid"`
	MessageID         *string `json:"messageId"`
	TargetWaMessageID string  `json:"targetWaMessageId"`
	Emoji             string  `json:"emoji"`
	FromMe            bool    `json:"fromMe"`
	Sender            *string `json:"sender"`
	SenderName        *string `json:"senderName"`
	OutboxID          string  `json:"outboxId,omitempty"`
}

// reactionContent is what a reaction row has in `message.content`, as the API
// writes it (`reactionContent`, in core/database/save-message-reaction.ts).
func reactionContent(emoji string) (string, error) {
	body, err := json.Marshal(map[string]map[string]string{"reaction": {"emoji": emoji}})
	return string(body), err
}

// reactionEmoji reads it back; empty when it removed the reaction.
func reactionEmoji(content string) string {
	var parsed struct {
		Reaction struct {
			Emoji string `json:"emoji"`
		} `json:"reaction"`
	}
	if json.Unmarshal([]byte(content), &parsed) != nil {
		return ""
	}
	return parsed.Reaction.Emoji
}

// SaveReaction stores a reaction that came from WhatsApp, received or typed on
// the phone, in one transaction with its chat and its event. As with a
// message, WhatsApp gets its ack only after this succeeds, and a redelivery
// changes nothing.
func (d *DB) SaveReaction(ctx context.Context, deviceID string, r Reaction) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		// It still moves the chat up, and counts as the person writing, as when
		// it was a message. The preview only follows the messages of the chat.
		chat, err := upsertChat(ctx, tx, deviceID, r.Chat, r.At, r.FromMe)
		if err != nil {
			return err
		}
		return tellReactionChange(ctx, tx, deviceID, chat, r, "", func() error {
			return insertReaction(ctx, tx, deviceID, chat, r)
		})
	}))
}

// CompleteReaction records that WhatsApp accepted a reaction of ours: its row,
// which the API created with the send, counts from now on.
func (d *DB) CompleteReaction(ctx context.Context, deviceID, outboxID string, r Reaction) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		chat, err := upsertChat(ctx, tx, deviceID, r.Chat, r.At, true)
		if err != nil {
			return err
		}
		content, err := reactionContent(r.Emoji)
		if err != nil {
			return err
		}
		return tellReactionChange(ctx, tx, deviceID, chat, r, outboxID, func() error {
			if err := markSent(ctx, tx, deviceID, outboxID); err != nil {
				return err
			}
			// What it says, and when WhatsApp took it, which is its place
			// among the other reactions to the same message.
			_, err := tx.Exec(ctx, `
				UPDATE message SET
					chat_id = $3, content = $4, target_wa_message_id = $5,
					occurred_at = $6::timestamp(3),
					reply_to_message_id = COALESCE(
						(SELECT q.id FROM message q WHERE q.chat_id = $3 AND q.wa_message_id = $5),
						reply_to_message_id),
					updated_at = now()
				WHERE id = $1 AND device_id = $2 AND content_type = 'reaction'`,
				outboxID, deviceID, chat.ID, content, r.TargetWaID, utc(r.At))
			return err
		})
	}))
}

// insertReaction stores a reaction as a row of its own. Nothing is replaced:
// a removal is a row with an empty emoji, and an older reaction that arrives
// late is older than what the message already shows. A reaction to a message
// that is not stored is kept too: the read finds it by WhatsApp's id. The
// chat is locked by upsertChat, and created_at is the clock at the insert (see
// insertMessage). It neither waits for an answer nor answers (trackChat).
func insertReaction(ctx context.Context, tx pgx.Tx, deviceID string, chat storedChat, r Reaction) error {
	content, err := reactionContent(r.Emoji)
	if err != nil {
		return err
	}
	sender := r.SenderJID
	if r.Chat.IsGroup && !r.FromMe {
		sender = r.Reactor
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO message (id, account_id, device_id, chat_id, wa_message_id, sender_jid, sender_name,
			type, content_type, content, target_wa_message_id, reply_to_message_id,
			occurred_at, created_at, source, status)
		SELECT $1, $2, $3, $4, $5, $6, $7,
			(CASE WHEN $8 THEN 'OUTBOUND' ELSE 'INBOUND' END)::message_direction,
			'reaction', $9, $10,
			(SELECT id FROM message WHERE chat_id = $4 AND wa_message_id = $10),
			$11::timestamp(3), clock_timestamp(),
			CASE WHEN $8 THEN 'phone'::message_source END,
			CASE WHEN $8 THEN 'SERVER_ACK'::message_status END
		ON CONFLICT (chat_id, wa_message_id) DO NOTHING`,
		uuid.NewString(), chat.AccountID, deviceID, chat.ID, r.WaID, nullable(sender),
		nullable(r.SenderName), r.FromMe, content, r.TargetWaID, utc(r.At))
	if err != nil || tag.RowsAffected() == 0 {
		return err
	}
	return trackChat(ctx, tx, chat.ID, Message{Type: "reaction", FromMe: r.FromMe, SentAt: r.At}, true)
}

// shownReaction is the emoji that a message shows from one person: the one of
// their newest reaction row, empty when there is none or it was removed. Ours
// is every outbound row, and counts once WhatsApp took it; in a group a
// person is the sender of the row, and in a private chat every inbound row is
// of the person of the chat. The API decides the same way (`shownReaction`,
// in core/database/save-message-reaction.ts, and the read of a conversation):
// change them together.
func shownReaction(ctx context.Context, tx pgx.Tx, chatID string, r Reaction) (string, error) {
	var content string
	err := tx.QueryRow(ctx, `
		SELECT content FROM message
		WHERE chat_id = $1 AND content_type = 'reaction' AND target_wa_message_id = $2
		  AND type = (CASE WHEN $3 THEN 'OUTBOUND' ELSE 'INBOUND' END)::message_direction
		  AND ($3 OR NOT $4 OR sender_jid = $5)
		  AND (status IS NULL OR status NOT IN ('PENDING', 'SENDING', 'FAILED', 'UNCERTAIN'))
		ORDER BY occurred_at DESC, created_at DESC, id DESC
		LIMIT 1`,
		chatID, r.TargetWaID, r.FromMe, r.Chat.IsGroup, r.Reactor).Scan(&content)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return reactionEmoji(content), err
}

// tellReactionChange runs change, which stores a reaction row or settles the
// send of one, and adds the event only when the emoji that people see changed
// (not on a redelivery, nor for an older reaction that arrives late, nor for
// the removal of one nobody saw). The event is the last statement. The chat,
// locked by upsertChat, keeps other writers out. The API does the same
// (`tellReactionChange`, in core/database/save-message-reaction.ts): change
// both together.
func tellReactionChange(
	ctx context.Context, tx pgx.Tx, deviceID string, chat storedChat, r Reaction, outboxID string,
	change func() error,
) error {
	before, err := shownReaction(ctx, tx, chat.ID, r)
	if err != nil {
		return err
	}
	if err := change(); err != nil {
		return err
	}
	after, err := shownReaction(ctx, tx, chat.ID, r)
	if err != nil || before == after {
		return err
	}

	var messageID *string
	err = tx.QueryRow(ctx, `
		SELECT id FROM message WHERE chat_id = $1 AND wa_message_id = $2`,
		chat.ID, r.TargetWaID).Scan(&messageID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	return appendEvent(ctx, tx, deviceID, EventMessageReaction, messageReaction{
		ChatID: chat.ID, ChatJID: r.Chat.JID, MessageID: messageID,
		TargetWaMessageID: r.TargetWaID, Emoji: after, FromMe: r.FromMe,
		Sender: nullable(r.SenderJID), SenderName: nullable(r.SenderName),
		OutboxID: outboxID,
	})
}
