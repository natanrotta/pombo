package db

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// Statuses of a send that the connector writes (Prisma enum `message_status`).
const (
	OutboxUncertain = "UNCERTAIN"
	OutboxFailed    = "FAILED"
	OutboxDelivered = "DELIVERY_ACK"
	OutboxRead      = "READ"
)

// OutboxItem is a claimed send: a row of `message` that the API accepted.
type OutboxItem struct {
	ID string
	// ToJID is the JID of the row's chat.
	ToJID string
	// Outgoing is what to send, as the API wrote it: JSON with its `type`.
	Outgoing string
	WaID     string
	Attempts int
}

type messageStatus struct {
	OutboxID string `json:"outboxId"`
	Status   string `json:"status"`
	Reason   string `json:"reason,omitempty"`
}

// ClaimNext takes the next sendable message and marks it SENDING, with its
// WhatsApp id, BEFORE anything leaves: if the outcome is lost, the row says so
// and a later receipt can still find it.
//
// A chat's messages leave in order, so one that waits holds back only its own
// chat. While first contacts are paused, only they wait. Only a device of a QR
// code has rows here: the sends of the other channels never wait for a claim.
func (d *DB) ClaimNext(ctx context.Context, deviceID, newWaID string) (*OutboxItem, error) {
	var item OutboxItem
	err := d.pool.QueryRow(ctx, `
		UPDATE message SET
			status = 'SENDING',
			attempts = attempts + 1,
			wa_message_id = COALESCE(wa_message_id, $2),
			updated_at = now()
		WHERE id = (
			SELECT m.id FROM message m
			JOIN device_whatsapp w ON w.device_id = m.device_id
			WHERE m.device_id = $1
			  AND m.type = 'OUTBOUND'
			  AND m.status = 'PENDING'
			  AND m.outgoing IS NOT NULL
			  AND m.send_after <= now()
			  AND m.expires_at > now()
			  AND NOT (m.is_first_contact AND COALESCE(w.outreach_paused_until > now(), false))
			  AND NOT EXISTS (
				SELECT 1 FROM message earlier
				WHERE earlier.device_id = m.device_id
				  AND earlier.chat_id = m.chat_id
				  AND earlier.status IN ('PENDING', 'SENDING')
				  AND (earlier.created_at, earlier.id) < (m.created_at, m.id))
			ORDER BY m.created_at, m.id
			LIMIT 1
			FOR UPDATE OF m SKIP LOCKED)
		RETURNING id, (SELECT jid FROM chat WHERE id = message.chat_id), outgoing, wa_message_id, attempts`,
		deviceID, newWaID).
		Scan(&item.ID, &item.ToJID, &item.Outgoing, &item.WaID, &item.Attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// CompleteSend records a send WhatsApp accepted: the queued row becomes the
// message as WhatsApp has it. Its echo may have done that first (SaveMessage),
// and then nothing is left to do here.
func (d *DB) CompleteSend(ctx context.Context, deviceID, outboxID string, m Message) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		chat, err := upsertChat(ctx, tx, deviceID, m.Chat, m.SentAt, true)
		if err != nil {
			return err
		}
		filled, err := fillOwn(ctx, tx, deviceID, chat, outboxID, &m)
		if err != nil || !filled {
			return err
		}
		return ownSent(ctx, tx, deviceID, chat, m)
	}))
}

// fillOwn turns a send that the API queued into the message WhatsApp took:
// what it says, its original and when. The row is found by its id (the send
// that completes) or by its WhatsApp id (its echo, which can come first: the id
// is given at the claim). Whoever comes second finds `raw` filled and changes
// nothing, so one of the two gets true: that one tells the chat and the event.
//
// A receipt may have arrived first, so the status only moves forward. A row
// that only carries a reaction or a delete is not one, nor is a message that
// was deleted for everyone or whose original was purged: a late echo must not
// write them again. m.ID becomes the id of the row.
func fillOwn(
	ctx context.Context, tx pgx.Tx, deviceID string, chat storedChat, id string, m *Message,
) (bool, error) {
	var filled string
	err := tx.QueryRow(ctx, `
		UPDATE message SET
			status = CASE WHEN status IN ('PENDING', 'SENDING', 'UNCERTAIN')
				THEN 'SERVER_ACK'::message_status ELSE status END,
			chat_id = $2,
			wa_message_id = COALESCE(wa_message_id, $4),
			content = $5, content_type = $6, raw = $7,
			sender_jid = $8, sender_name = $9,
			has_media = $10, media_mime_type = $11, media_size = $12,
			-- A file the API did not keep a copy of (it came from a URL) is
			-- copied to the storage by its media loop.
			media_status = CASE WHEN $10 AND media_status IS NULL
				THEN 'PENDING'::media_status ELSE media_status END,
			is_forwarded = $13, occurred_at = $14,
			reply_to_message_id = COALESCE(
				(SELECT q.id FROM message q WHERE q.chat_id = $2 AND q.wa_message_id = $15),
				reply_to_message_id),
			updated_at = now()
		WHERE device_id = $1 AND type = 'OUTBOUND'
		  AND raw IS NULL AND outgoing IS NOT NULL AND deleted_at IS NULL
		  AND content_type NOT IN ('reaction', 'revoke')
		  AND (id = $3 OR wa_message_id = $4)
		RETURNING id`,
		deviceID, chat.ID, id, m.WaID, m.Content, m.Type, m.Raw,
		m.SenderJID, nullable(m.SenderName),
		m.HasMedia, nullable(m.MediaMime), mediaSize(m.MediaSize),
		m.IsForwarded, utc(m.SentAt), nullable(m.ReplyToWaID)).Scan(&filled)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	m.ID = filled
	return true, nil
}

// ownSent is what follows a send that fillOwn completed: the chat knows we
// answered, and the one `message.sent` of the send. The event is the last
// statement.
func ownSent(ctx context.Context, tx pgx.Tx, deviceID string, chat storedChat, m Message) error {
	if err := trackChat(ctx, tx, chat.ID, m, true); err != nil {
		return err
	}
	return appendEvent(ctx, tx, deviceID, EventMessageSent, messageSent{
		messageReceived: messageReceived{
			MessageID: m.ID, ChatID: chat.ID, ChatJID: m.Chat.JID, MessageType: m.Type,
		},
		Origin: "pingo", OutboxID: m.ID,
	})
}

// markSent moves a claimed row that only carries a reaction or a delete for
// everyone to SERVER_ACK. A receipt may have arrived first, so the status only
// moves forward.
func markSent(ctx context.Context, tx pgx.Tx, deviceID, outboxID string) error {
	_, err := tx.Exec(ctx, `
		UPDATE message SET status = 'SERVER_ACK', updated_at = now()
		WHERE id = $1 AND device_id = $2 AND type = 'OUTBOUND'
		  AND status IN ('SENDING', 'UNCERTAIN')`,
		outboxID, deviceID)
	return err
}

// Reschedule puts back a message that certainly did not leave.
func (d *DB) Reschedule(ctx context.Context, outboxID string, at time.Time) error {
	_, err := d.pool.Exec(ctx, `
		UPDATE message SET status = 'PENDING', send_after = $2, updated_at = now()
		WHERE id = $1 AND status = 'SENDING'`, outboxID, utc(at))
	return err
}

// ownDevices keeps a sweep on the devices of a QR code: the sends of the other
// channels are in the same table, and are never the connector's.
const ownDevices = `device_id IN (SELECT device_id FROM device_whatsapp)`

// EndSend settles a claimed message as FAILED or UNCERTAIN, unless a receipt
// already proved it was delivered.
func (d *DB) EndSend(ctx context.Context, deviceID, outboxID, status, reason string) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		return endSends(ctx, tx, status, reason,
			`id = $3 AND device_id = $4 AND status = 'SENDING' AND `+ownDevices,
			outboxID, deviceID)
	}))
}

// RecoverInterrupted runs once at boot, before any worker: a row still SENDING
// belongs to a process that died mid-send, so nobody knows whether it left.
func (d *DB) RecoverInterrupted(ctx context.Context) error {
	return d.inTx(ctx, func(tx pgx.Tx) error {
		return endSends(ctx, tx, OutboxUncertain, "interrupted", `status = 'SENDING' AND `+ownDevices)
	})
}

// ExpireStale fails what was not sent in time, including for devices that are
// offline and therefore have no worker.
func (d *DB) ExpireStale(ctx context.Context) error {
	return d.inTx(ctx, func(tx pgx.Tx) error {
		return endSends(ctx, tx, OutboxFailed, "expired",
			`status = 'PENDING' AND expires_at <= now() AND `+ownDevices)
	})
}

// endSends writes why only on a FAILED row (`message_error_chk` allows an
// error nowhere else): the reason of an UNCERTAIN one is in its event.
func endSends(ctx context.Context, tx pgx.Tx, status, reason, where string, args ...any) error {
	rows, err := tx.Query(ctx, `
		UPDATE message SET
			status = $1::message_status,
			error_reason = CASE WHEN $1 = 'FAILED' THEN $2 END,
			failed_at = CASE WHEN $1 = 'FAILED' THEN now() END,
			updated_at = now()
		WHERE type = 'OUTBOUND' AND `+where+`
		RETURNING device_id, id`, append([]any{status, reason}, args...)...)
	if err != nil {
		return err
	}
	type ended struct{ DeviceID, ID string }
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[ended])
	if err != nil {
		return err
	}
	for _, item := range items {
		if err := appendEvent(ctx, tx, item.DeviceID, EventMessageStatus,
			messageStatus{OutboxID: item.ID, Status: status, Reason: reason}); err != nil {
			return err
		}
	}
	return nil
}

// ApplyReceipt raises the status of what we sent, through Pingo or typed on
// the phone. It only moves forward, and it also settles an UNCERTAIN send: the
// receipt proves it left. (A FAILED one stays: WhatsApp rejected it, so no
// receipt can belong to it.) `at` is when the person received or read it. Only
// a send of Pingo's gets the event `message.status`.
func (d *DB) ApplyReceipt(ctx context.Context, deviceID string, waIDs []string, status string, at time.Time) error {
	from := []string{"SENDING", OutboxUncertain, "SERVER_ACK"}
	if status == OutboxRead {
		from = append(from, OutboxDelivered)
	}
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		return endReceipts(ctx, tx, deviceID, waIDs, status, at, from)
	}))
}

func endReceipts(
	ctx context.Context, tx pgx.Tx, deviceID string, waIDs []string, status string, at time.Time, from []string,
) error {
	rows, err := tx.Query(ctx, `
		UPDATE message SET
			status = $3::message_status,
			delivered_at = COALESCE(delivered_at, $5),
			read_at = CASE WHEN $3 = 'READ' THEN COALESCE(read_at, $5) ELSE read_at END,
			updated_at = now()
		WHERE device_id = $1 AND wa_message_id = ANY($2) AND type = 'OUTBOUND'
		  AND (status IS NULL OR status::text = ANY($4))
		RETURNING id, (source IS DISTINCT FROM 'phone')`,
		deviceID, waIDs, status, from, utc(at))
	if err != nil {
		return err
	}
	type receipt struct {
		ID   string
		Ours bool
	}
	receipts, err := pgx.CollectRows(rows, pgx.RowToStructByPos[receipt])
	if err != nil {
		return err
	}
	for _, r := range receipts {
		if !r.Ours {
			continue
		}
		if err := appendEvent(ctx, tx, deviceID, EventMessageStatus,
			messageStatus{OutboxID: r.ID, Status: status}); err != nil {
			return err
		}
	}
	return nil
}
