package db

import (
	"context"
	"errors"
	"math"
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

// Message is a message of either direction. Raw is what wa.EncodeRaw returns.
type Message struct {
	ID         string
	Chat       Chat
	WaID       string
	SenderJID  string
	SenderName string
	FromMe     bool
	Type       string
	HasMedia   bool
	MediaMime  string
	MediaSize  uint64
	// ReplyToWaID is WhatsApp's id of what it answers.
	ReplyToWaID string
	IsForwarded bool
	Content     string
	Raw         string
	SentAt      time.Time
	// Historic is a message from the imported history: one received is stored
	// as read (it was, on the phone), and one of ours with HistoryStatus.
	Historic bool
	// HistoryStatus is how far one of ours got, as the phone reported it
	// (SERVER_ACK, DELIVERY_ACK, READ or PLAYED); "" when it did not say.
	HistoryStatus string
}

// storedChat is the row of a chat, locked until the end of the transaction.
type storedChat struct{ ID, AccountID string }

type messageReceived struct {
	MessageID   string `json:"messageId"`
	ChatID      string `json:"chatId"`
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
		chat, err := upsertChat(ctx, tx, deviceID, m.Chat, m.SentAt, m.FromMe)
		if err != nil {
			return err
		}
		inserted, err := insertMessage(ctx, tx, deviceID, chat, &m)
		if err != nil || !inserted {
			return err
		}
		event := messageReceived{MessageID: m.ID, ChatID: chat.ID, ChatJID: m.Chat.JID, MessageType: m.Type}
		if m.FromMe {
			// The echo of one of our sends can be saved before CompleteSend: the
			// event still names the send, so the dashboard settles it.
			outboxID, err := outboxOf(ctx, tx, deviceID, m.WaID)
			if err != nil {
				return err
			}
			origin := "phone"
			if outboxID != "" {
				origin = "pingo"
			}
			return appendEvent(ctx, tx, deviceID, EventMessageSent,
				messageSent{messageReceived: event, Origin: origin, OutboxID: outboxID})
		}
		return appendEvent(ctx, tx, deviceID, EventMessageReceived, event)
	}))
}

// outboxOf is the id of the send of ours that has this WhatsApp id, or "".
// The id is given when the send is claimed, before the socket.
func outboxOf(ctx context.Context, tx pgx.Tx, deviceID, waID string) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `
		SELECT id FROM outbox_message WHERE device_id = $1 AND wa_message_id = $2
		LIMIT 1`, deviceID, waID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return id, err
}

// insertMessage returns false for a message that is already stored. What we sent
// takes its source from the queue's row, and how far it got: WhatsApp has it,
// and a receipt that came first is already there, written when the row was last
// updated.
func insertMessage(
	ctx context.Context, tx pgx.Tx, deviceID string, chat storedChat, m *Message,
) (bool, error) {
	m.ID = uuid.NewString()
	tag, err := tx.Exec(ctx, `
		INSERT INTO message (id, account_id, device_id, chat_id, wa_message_id, sender_jid, sender_name,
			type, content_type, has_media, media_mime_type, media_size, is_forwarded,
			content, raw, occurred_at,
			reply_to_message_id, source, sent_by_user_id, status, delivered_at, read_at)
		SELECT $1, $2, $3, $4, $5, $6, $7,
			(CASE WHEN $8 THEN 'OUTBOUND' ELSE 'INBOUND' END)::message_direction,
			$9, $10, $11, $12, $13, $14, $15, $16,
			(SELECT id FROM message WHERE chat_id = $4 AND wa_message_id = $17),
			CASE WHEN $8 THEN COALESCE(o.source::text, 'phone')::message_source END,
			o.sent_by_user_id,
			CASE
				WHEN o.status IN ('DELIVERY_ACK', 'READ') THEN o.status
				WHEN $8 AND $19 <> '' THEN $19::text::message_status
				WHEN $8 THEN 'SERVER_ACK'
			END,
			CASE
				WHEN o.status IN ('DELIVERY_ACK', 'READ') THEN o.updated_at
				WHEN $8 AND $19 IN ('DELIVERY_ACK', 'READ', 'PLAYED') THEN $16
			END,
			CASE
				WHEN o.status = 'READ' THEN o.updated_at
				WHEN $8 AND $19 IN ('READ', 'PLAYED') THEN $16
				-- A received message of the history was read on the phone: it
				-- never counts as unread here.
				WHEN NOT $8 AND $18 THEN $16
			END
		FROM (SELECT) AS one
		LEFT JOIN outbox_message o ON $8 AND o.device_id = $3 AND o.wa_message_id = $5
		ON CONFLICT (chat_id, wa_message_id) DO NOTHING`,
		m.ID, chat.AccountID, deviceID, chat.ID, m.WaID, m.SenderJID, nullable(m.SenderName),
		m.FromMe, m.Type, m.HasMedia, nullable(m.MediaMime), mediaSize(m.MediaSize), m.IsForwarded,
		m.Content, m.Raw, utc(m.SentAt), nullable(m.ReplyToWaID), m.Historic, m.HistoryStatus)
	return err == nil && tag.RowsAffected() == 1, err
}

// mediaSize is null when unknown. The sender declares it, so it can also be a
// number that does not fit the column.
func mediaSize(size uint64) *int32 {
	if size == 0 || size > math.MaxInt32 {
		return nil
	}
	return new(int32(size))
}

// upsertChat returns ErrNotFound when the device does not exist (any more).
func upsertChat(
	ctx context.Context, tx pgx.Tx, deviceID string, chat Chat, at time.Time, fromMe bool,
) (storedChat, error) {
	var stored storedChat
	if err := mergePhoneChat(ctx, tx, deviceID, chat); err != nil {
		return stored, err
	}
	var inboundAt *time.Time
	if !fromMe {
		inboundAt = nullableTime(at)
	}
	err := tx.QueryRow(ctx, `
		INSERT INTO chat (account_id, device_id, jid, phone, name, is_group,
			last_message_at, last_inbound_at, updated_at)
		SELECT d.account_id, d.id, $2, $3, $4, $5, $6, $7, now()
		FROM device d JOIN device_whatsapp w ON w.device_id = d.id
		WHERE d.id = $1
		ON CONFLICT (device_id, jid) DO UPDATE SET
			phone = COALESCE(EXCLUDED.phone, chat.phone),
			name = COALESCE(EXCLUDED.name, chat.name),
			last_message_at = GREATEST(chat.last_message_at, EXCLUDED.last_message_at),
			last_inbound_at = GREATEST(chat.last_inbound_at, EXCLUDED.last_inbound_at),
			updated_at = now()
		RETURNING id, account_id`,
		deviceID, chat.JID, nullable(chat.Phone), nullable(chat.Name), chat.IsGroup,
		nullableTime(at), inboundAt).Scan(&stored.ID, &stored.AccountID)
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrNotFound
	}
	return stored, err
}

// mergePhoneChat moves a conversation stored under the phone JID to its LID,
// once WhatsApp reveals it. Otherwise one person would have two chats, and the
// first-contact rule would not see that they had already written. The chat keeps
// its id, unless the LID already has one.
func mergePhoneChat(ctx context.Context, tx pgx.Tx, deviceID string, chat Chat) error {
	if chat.IsGroup || chat.Phone == "" {
		return nil
	}
	phoneJID := chat.Phone + "@s.whatsapp.net"
	if phoneJID == chat.JID {
		return nil
	}
	// Both are locked, always in the same order, before anything changes: no
	// message can arrive in the chat that leaves.
	rows, err := tx.Query(ctx, `
		SELECT id, jid FROM chat WHERE device_id = $1 AND jid IN ($2, $3)
		ORDER BY id FOR UPDATE`, deviceID, phoneJID, chat.JID)
	if err != nil {
		return err
	}
	type found struct{ ID, JID string }
	chats, err := pgx.CollectRows(rows, pgx.RowToStructByPos[found])
	if err != nil {
		return err
	}
	var phoneID, lidID string
	for _, c := range chats {
		if c.JID == phoneJID {
			phoneID = c.ID
		} else {
			lidID = c.ID
		}
	}
	if phoneID == "" {
		return nil
	}
	if lidID == "" {
		err = renameChat(ctx, tx, phoneID, phoneJID, chat.JID)
	} else {
		err = mergeChats(ctx, tx, phoneID, lidID, phoneJID, chat.JID)
	}
	if err != nil {
		return err
	}
	// Unsent rows follow, or the same person would have two parallel queues.
	_, err = tx.Exec(ctx, `
		UPDATE outbox_message SET to_jid = $3, updated_at = now()
		WHERE device_id = $1 AND to_jid = $2 AND status = 'PENDING'`,
		deviceID, phoneJID, chat.JID)
	return err
}

// renameChat gives a chat its new JID. In a private chat that JID is also who
// reacted (Reaction.Reactor), so the reactions follow it.
func renameChat(ctx context.Context, tx pgx.Tx, chatID, fromJID, toJID string) error {
	if _, err := tx.Exec(ctx, `UPDATE chat SET jid = $2, updated_at = now() WHERE id = $1`,
		chatID, toJID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `
		UPDATE message_reaction SET reactor = $3, updated_at = now()
		WHERE chat_id = $1 AND reactor = $2`, chatID, fromJID, toJID)
	return err
}

// mergeChats needs both chats locked. A message that both have is kept once,
// and so is a reaction (the newest).
func mergeChats(ctx context.Context, tx pgx.Tx, fromID, toID, fromJID, toJID string) error {
	if _, err := tx.Exec(ctx, `
		UPDATE chat SET
			name = COALESCE(chat.name, old.name),
			last_message_at = GREATEST(chat.last_message_at, old.last_message_at),
			last_inbound_at = GREATEST(chat.last_inbound_at, old.last_inbound_at),
			-- The moved messages do not fire message_revive_chat (an UPDATE):
			-- a live chat that merges in keeps the one that stays live.
			deleted_at = CASE WHEN old.deleted_at IS NULL THEN NULL ELSE chat.deleted_at END,
			updated_at = now()
		FROM chat old WHERE old.id = $1 AND chat.id = $2`, fromID, toID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE message m SET chat_id = $2, updated_at = now()
		WHERE m.chat_id = $1 AND NOT EXISTS (
			SELECT 1 FROM message o
			WHERE o.chat_id = $2 AND o.wa_message_id = m.wa_message_id)`,
		fromID, toID); err != nil {
		return err
	}
	if err := moveReactions(ctx, tx, fromID, toID, fromJID, toJID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `DELETE FROM chat WHERE id = $1`, fromID)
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
			if _, err := upsertChat(ctx, tx, deviceID, chat.Chat, chat.LastMessageAt, true); err != nil {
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

// StoredMessage is what quoting, reacting, deleting and fetching media need.
type StoredMessage struct {
	ChatJID   string
	WaID      string
	SenderJID string
	// Raw is empty once the message is deleted, or its original was purged.
	Raw string
	// Outbound is a message of ours, sent through Pingo or typed on the phone.
	Outbound bool
	Deleted  bool
}

// storedColumns are read by scanStored, in its order.
const storedColumns = `c.jid, m.wa_message_id, coalesce(m.sender_jid, ''), coalesce(m.raw, ''),
	m.type = 'OUTBOUND', m.deleted_at IS NOT NULL`

func scanStored(row pgx.Row) (StoredMessage, error) {
	var m StoredMessage
	err := row.Scan(&m.ChatJID, &m.WaID, &m.SenderJID, &m.Raw, &m.Outbound, &m.Deleted)
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrNotFound
	}
	return m, err
}

// FindMessage loads a message by its Pingo id, deleted or without its original
// too: whoever needs Raw checks it.
func (d *DB) FindMessage(ctx context.Context, deviceID, id string) (StoredMessage, error) {
	return scanStored(d.pool.QueryRow(ctx, `
		SELECT `+storedColumns+`
		FROM message m JOIN chat c ON c.id = m.chat_id
		WHERE m.device_id = $1 AND m.id = $2 AND m.wa_message_id IS NOT NULL`, deviceID, id))
}

// FindOwnByWaID answers a retry: someone could not decrypt what we sent.
func (d *DB) FindOwnByWaID(ctx context.Context, deviceID, waID string) (StoredMessage, error) {
	return scanStored(d.pool.QueryRow(ctx, `
		SELECT `+storedColumns+`
		FROM message m JOIN chat c ON c.id = m.chat_id
		WHERE m.device_id = $1 AND m.wa_message_id = $2 AND m.type = 'OUTBOUND'
		  AND m.raw IS NOT NULL
		LIMIT 1`, deviceID, waID))
}
