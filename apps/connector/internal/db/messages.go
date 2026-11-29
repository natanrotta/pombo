package db

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Chat identifies a conversation by its canonical JID.
type Chat struct {
	JID     string
	Phone   string
	Name    string
	IsGroup bool
}

// Message is a message of either direction, its content already sealed.
type Message struct {
	ID         string
	Chat       Chat
	WaID       string
	SenderJID  string
	SenderName string
	FromMe     bool
	Type       string
	HasMedia   bool
	Content    string
	Raw        string
	SentAt     time.Time
}

type messageReceived struct {
	MessageID   string `json:"messageId"`
	ChatJID     string `json:"chatJid"`
	MessageType string `json:"messageType"`
}

type messageSent struct {
	messageReceived
	// Origin is "pingo", or "phone" for what the owner typed on another device.
	Origin   string `json:"origin"`
	OutboxID string `json:"outboxId,omitempty"`
}

// SaveMessage stores a message that came from WhatsApp, with its event, in one
// transaction. WhatsApp gets its ack only after this succeeds, so a redelivery
// is expected: it must neither fail nor produce a second event.
func (d *DB) SaveMessage(ctx context.Context, deviceID string, m Message) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		if err := upsertChat(ctx, tx, deviceID, m.Chat, m.SentAt, m.FromMe); err != nil {
			return err
		}
		inserted, err := insertMessage(ctx, tx, deviceID, &m)
		if err != nil || !inserted {
			return err
		}
		event := messageReceived{MessageID: m.ID, ChatJID: m.Chat.JID, MessageType: m.Type}
		if m.FromMe {
			return appendEvent(ctx, tx, deviceID, EventMessageSent,
				messageSent{messageReceived: event, Origin: "phone"})
		}
		return appendEvent(ctx, tx, deviceID, EventMessageReceived, event)
	}))
}

// insertMessage also sets how far a message of ours got. WhatsApp has it, and a
// receipt that came first is already in the queue's row.
func insertMessage(ctx context.Context, tx pgx.Tx, deviceID string, m *Message) (bool, error) {
	m.ID = uuid.NewString()
	tag, err := tx.Exec(ctx, `
		INSERT INTO message (id, device_id, chat_jid, wa_message_id, sender_jid, sender_name,
			from_me, type, has_media, content_encrypted, raw_encrypted, sent_at, status)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
			CASE WHEN $7 THEN COALESCE((
				SELECT status FROM outbox_message
				WHERE device_id = $2 AND wa_message_id = $4
				  AND status IN ('SERVER_ACK', 'DELIVERY_ACK', 'READ')), 'SERVER_ACK') END)
		ON CONFLICT (device_id, chat_jid, wa_message_id) DO NOTHING`,
		m.ID, deviceID, m.Chat.JID, m.WaID, m.SenderJID, nullable(m.SenderName),
		m.FromMe, m.Type, m.HasMedia, m.Content, m.Raw, utc(m.SentAt))
	return err == nil && tag.RowsAffected() == 1, err
}

func upsertChat(ctx context.Context, tx pgx.Tx, deviceID string, chat Chat, at time.Time, fromMe bool) error {
	if err := mergePhoneChat(ctx, tx, deviceID, chat); err != nil {
		return err
	}
	var inboundAt *time.Time
	if !fromMe {
		inboundAt = nullableTime(at)
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO chat (device_id, jid, phone, name, is_group, last_message_at, last_inbound_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, now())
		ON CONFLICT (device_id, jid) DO UPDATE SET
			phone = COALESCE(EXCLUDED.phone, chat.phone),
			name = COALESCE(EXCLUDED.name, chat.name),
			last_message_at = GREATEST(chat.last_message_at, EXCLUDED.last_message_at),
			last_inbound_at = GREATEST(chat.last_inbound_at, EXCLUDED.last_inbound_at),
			updated_at = now()`,
		deviceID, chat.JID, nullable(chat.Phone), nullable(chat.Name), chat.IsGroup,
		nullableTime(at), inboundAt)
	return err
}

// mergePhoneChat moves a conversation stored under the phone JID to its LID,
// once WhatsApp reveals it. Otherwise one person would have two chats, and the
// first-contact rule would not see that they had already written.
func mergePhoneChat(ctx context.Context, tx pgx.Tx, deviceID string, chat Chat) error {
	if chat.IsGroup || chat.Phone == "" {
		return nil
	}
	phoneJID := chat.Phone + "@s.whatsapp.net"
	if phoneJID == chat.JID {
		return nil
	}
	var lastMessageAt, lastInboundAt *time.Time
	var name *string
	err := tx.QueryRow(ctx, `
		DELETE FROM chat WHERE device_id = $1 AND jid = $2
		RETURNING name, last_message_at, last_inbound_at`,
		deviceID, phoneJID).Scan(&name, &lastMessageAt, &lastInboundAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO chat (device_id, jid, phone, name, last_message_at, last_inbound_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, now())
		ON CONFLICT (device_id, jid) DO UPDATE SET
			name = COALESCE(chat.name, EXCLUDED.name),
			last_message_at = GREATEST(chat.last_message_at, EXCLUDED.last_message_at),
			last_inbound_at = GREATEST(chat.last_inbound_at, EXCLUDED.last_inbound_at)`,
		deviceID, chat.JID, chat.Phone, name, lastMessageAt, lastInboundAt); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE message m SET chat_jid = $3
		WHERE m.device_id = $1 AND m.chat_jid = $2 AND NOT EXISTS (
			SELECT 1 FROM message o
			WHERE o.device_id = $1 AND o.chat_jid = $3 AND o.wa_message_id = m.wa_message_id)`,
		deviceID, phoneJID, chat.JID); err != nil {
		return err
	}
	// Unsent rows follow, or the same person would have two parallel queues.
	_, err = tx.Exec(ctx, `
		UPDATE outbox_message SET to_jid = $3, updated_at = now()
		WHERE device_id = $1 AND to_jid = $2 AND status IN ('HELD', 'PENDING')`,
		deviceID, phoneJID, chat.JID)
	return err
}

// KnownChat is a conversation that existed before the number was paired.
type KnownChat struct {
	Chat
	LastMessageAt time.Time
	// LastInboundAt is zero when the person never wrote.
	LastInboundAt time.Time
}

// SeedChats records who already talks to this number, from the history the
// phone sends at pairing. Without it every old contact would count as a first
// contact. Message content is not kept.
func (d *DB) SeedChats(ctx context.Context, deviceID string, chats []KnownChat) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		for _, chat := range chats {
			if err := upsertChat(ctx, tx, deviceID, chat.Chat, chat.LastMessageAt, true); err != nil {
				return err
			}
			if chat.LastInboundAt.IsZero() {
				continue
			}
			if _, err := tx.Exec(ctx, `
				UPDATE chat SET last_inbound_at = GREATEST(last_inbound_at, $3)
				WHERE device_id = $1 AND jid = $2`,
				deviceID, chat.JID, utc(chat.LastInboundAt)); err != nil {
				return err
			}
		}
		return nil
	}))
}

func (d *DB) SetChatName(ctx context.Context, deviceID, jid, name string) error {
	_, err := d.pool.Exec(ctx, `
		UPDATE chat SET name = $3, updated_at = now() WHERE device_id = $1 AND jid = $2`,
		deviceID, jid, nullable(name))
	return err
}

// StoredMessage is what quoting, reacting and fetching media need.
type StoredMessage struct {
	ChatJID   string
	WaID      string
	SenderJID string
	Raw       string
}

func scanStored(row pgx.Row) (StoredMessage, error) {
	var m StoredMessage
	err := row.Scan(&m.ChatJID, &m.WaID, &m.SenderJID, &m.Raw)
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrNotFound
	}
	return m, err
}

func (d *DB) FindMessage(ctx context.Context, deviceID, id string) (StoredMessage, error) {
	return scanStored(d.pool.QueryRow(ctx, `
		SELECT chat_jid, wa_message_id, sender_jid, raw_encrypted
		FROM message WHERE device_id = $1 AND id = $2`, deviceID, id))
}

// FindOwnByWaID answers a retry: someone could not decrypt what we sent.
func (d *DB) FindOwnByWaID(ctx context.Context, deviceID, waID string) (StoredMessage, error) {
	return scanStored(d.pool.QueryRow(ctx, `
		SELECT chat_jid, wa_message_id, sender_jid, raw_encrypted
		FROM message WHERE device_id = $1 AND wa_message_id = $2 AND from_me
		LIMIT 1`, deviceID, waID))
}

// UnreadMessage is an inbound message not marked as read yet.
type UnreadMessage struct {
	WaID      string
	SenderJID string
}

func (d *DB) UnreadMessages(ctx context.Context, deviceID, chatJID string) ([]UnreadMessage, error) {
	rows, err := d.pool.Query(ctx, `
		SELECT wa_message_id, sender_jid FROM message
		WHERE device_id = $1 AND chat_jid = $2 AND NOT from_me AND read_at IS NULL
		ORDER BY sent_at DESC LIMIT 100`, deviceID, chatJID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[UnreadMessage])
}

func (d *DB) MarkRead(ctx context.Context, deviceID, chatJID string, waIDs []string) error {
	_, err := d.pool.Exec(ctx, `
		UPDATE message SET read_at = now()
		WHERE device_id = $1 AND chat_jid = $2 AND wa_message_id = ANY($3)
		  AND NOT from_me AND read_at IS NULL`, deviceID, chatJID, waIDs)
	return err
}
