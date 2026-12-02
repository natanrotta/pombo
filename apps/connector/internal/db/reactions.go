package db

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// OwnReactor is who reacted when it was the number itself, from the phone or
// through Pingo.
const OwnReactor = "me"

// Reaction is a reaction to a message. It is not a message: it is kept on the
// message it reacts to, one per person (`message_reaction`).
type Reaction struct {
	Chat Chat
	// TargetWaID is WhatsApp's id of the message it reacts to.
	TargetWaID string
	// Reactor is who reacted, the same for one person in a chat: OwnReactor,
	// the sender's JID in a group, or the chat's JID in a private chat.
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

// SaveReaction stores a reaction that came from WhatsApp, received or typed on
// the phone, in one transaction with its chat and its event. As with a
// message, WhatsApp gets its ack only after this succeeds, and a redelivery
// changes nothing.
func (d *DB) SaveReaction(ctx context.Context, deviceID string, r Reaction) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		// It still moves the chat up, and counts as the person writing, as when
		// it was a message. The preview only follows `message`.
		chat, err := upsertChat(ctx, tx, deviceID, r.Chat, r.At, r.FromMe)
		if err != nil {
			return err
		}
		return saveReaction(ctx, tx, deviceID, chat, r, "")
	}))
}

// CompleteReaction records a reaction of ours that WhatsApp accepted.
func (d *DB) CompleteReaction(ctx context.Context, deviceID, outboxID string, r Reaction) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		if err := markSent(ctx, tx, deviceID, outboxID); err != nil {
			return err
		}
		chat, err := upsertChat(ctx, tx, deviceID, r.Chat, r.At, true)
		if err != nil {
			return err
		}
		return saveReaction(ctx, tx, deviceID, chat, r, outboxID)
	}))
}

// saveReaction keeps the newest reaction of a person to a message. A reaction
// to a message that is not stored is kept too: the API finds it by WhatsApp's
// id.
//
// A removal is kept as a tombstone (a row with an empty emoji, which no read
// shows and the purge deletes), so an older reaction that arrives late still
// finds something newer and changes nothing. The incoming one wins when it is
// newer, or on the same instant (WhatsApp counts in seconds) when the stored
// one is a live reaction it changes: a removal wins a tie, and between two
// emojis the last to arrive does. A tombstone loses no tie.
//
// The event is added only when the emoji that people see changed (not on a
// redelivery, nor for the removal of a reaction nobody saw), and it is the
// last statement. `stored` reads the row as it was before the statement (one
// snapshot for all of it); the chat, locked by upsertChat, keeps other writers
// out. The API does the same (`saveMessageReaction`, in
// apps/api/src/core/database): change both together.
func saveReaction(
	ctx context.Context, tx pgx.Tx, deviceID string, chat storedChat, r Reaction, outboxID string,
) error {
	var before *string
	var after string
	err := tx.QueryRow(ctx, `
		WITH stored AS (
			SELECT emoji FROM message_reaction
			WHERE chat_id = $4 AND target_wa_message_id = $5 AND reactor = $6
		), saved AS (
			INSERT INTO message_reaction (id, account_id, device_id, chat_id, target_wa_message_id,
				reactor, from_me, sender_name, emoji, occurred_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
			ON CONFLICT (chat_id, target_wa_message_id, reactor) DO UPDATE SET
				emoji = EXCLUDED.emoji,
				from_me = EXCLUDED.from_me,
				sender_name = COALESCE(EXCLUDED.sender_name, message_reaction.sender_name),
				occurred_at = EXCLUDED.occurred_at,
				updated_at = now()
			WHERE message_reaction.occurred_at < EXCLUDED.occurred_at
				OR (message_reaction.occurred_at = EXCLUDED.occurred_at
					AND message_reaction.emoji <> ''
					AND message_reaction.emoji <> EXCLUDED.emoji)
			RETURNING emoji
		)
		SELECT (SELECT emoji FROM stored), emoji FROM saved`,
		uuid.NewString(), chat.AccountID, deviceID, chat.ID, r.TargetWaID,
		r.Reactor, r.FromMe, nullable(r.SenderName), r.Emoji, utc(r.At)).Scan(&before, &after)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // older than what is stored
	}
	if err != nil {
		return err
	}
	seen := ""
	if before != nil {
		seen = *before
	}
	if seen == after {
		return nil // the same emoji again, or nothing seen to remove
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
		TargetWaMessageID: r.TargetWaID, Emoji: r.Emoji, FromMe: r.FromMe,
		Sender: nullable(r.SenderJID), SenderName: nullable(r.SenderName),
		OutboxID: outboxID,
	})
}

// moveReactions joins the reactions of a chat that goes away to the one that
// stays, before the first is deleted (that would delete them). The person's
// own address in the old chat becomes the new one. Where both have one, the
// newest stays (a tombstone too). Both chats must be locked.
func moveReactions(ctx context.Context, tx pgx.Tx, fromID, toID, fromJID, toJID string) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO message_reaction (id, account_id, device_id, chat_id, target_wa_message_id,
			reactor, from_me, sender_name, emoji, occurred_at, created_at, updated_at)
		SELECT DISTINCT ON (r.target_wa_message_id, who.reactor) gen_random_uuid()::text,
			r.account_id, r.device_id, $2, r.target_wa_message_id, who.reactor, r.from_me,
			r.sender_name, r.emoji, r.occurred_at, r.created_at, now()
		FROM message_reaction r
		CROSS JOIN LATERAL (
			SELECT CASE WHEN r.reactor = $3::text THEN $4::text ELSE r.reactor END AS reactor) who
		WHERE r.chat_id = $1
		ORDER BY r.target_wa_message_id, who.reactor, r.occurred_at DESC
		ON CONFLICT (chat_id, target_wa_message_id, reactor) DO UPDATE SET
			emoji = EXCLUDED.emoji,
			from_me = EXCLUDED.from_me,
			sender_name = COALESCE(EXCLUDED.sender_name, message_reaction.sender_name),
			occurred_at = EXCLUDED.occurred_at,
			updated_at = now()
		WHERE message_reaction.occurred_at < EXCLUDED.occurred_at`,
		fromID, toID, fromJID, toJID)
	return err
}
