package db

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// Outbox statuses the connector writes (Prisma enum `message_status`).
const (
	OutboxUncertain = "UNCERTAIN"
	OutboxFailed    = "FAILED"
	OutboxDelivered = "DELIVERY_ACK"
	OutboxRead      = "READ"
)

// OutboxItem is a claimed send.
type OutboxItem struct {
	ID       string
	ToJID    string
	Type     string
	Content  string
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
// chat. While first contacts are paused, only they wait.
func (d *DB) ClaimNext(ctx context.Context, deviceID, newWaID string) (*OutboxItem, error) {
	var item OutboxItem
	err := d.pool.QueryRow(ctx, `
		UPDATE outbox_message SET
			status = 'SENDING',
			attempts = attempts + 1,
			wa_message_id = COALESCE(wa_message_id, $2),
			updated_at = now()
		WHERE id = (
			SELECT o.id FROM outbox_message o
			JOIN device_whatsapp w ON w.device_id = o.device_id
			WHERE o.device_id = $1
			  AND o.status = 'PENDING'
			  AND o.send_after <= now()
			  AND o.expires_at > now()
			  AND NOT (o.is_first_contact AND COALESCE(w.outreach_paused_until > now(), false))
			  AND NOT EXISTS (
				SELECT 1 FROM outbox_message earlier
				WHERE earlier.device_id = o.device_id
				  AND earlier.to_jid = o.to_jid
				  AND earlier.status IN ('PENDING', 'SENDING')
				  AND (earlier.created_at, earlier.id) < (o.created_at, o.id))
			ORDER BY o.created_at, o.id
			LIMIT 1
			FOR UPDATE OF o SKIP LOCKED)
		RETURNING id, to_jid, type::text, content, wa_message_id, attempts`,
		deviceID, newWaID).
		Scan(&item.ID, &item.ToJID, &item.Type, &item.Content, &item.WaID, &item.Attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// CompleteSend records a send WhatsApp accepted. A receipt may have arrived
// first, so the status only moves forward.
func (d *DB) CompleteSend(ctx context.Context, deviceID, outboxID string, m Message) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		if err := markSent(ctx, tx, deviceID, outboxID); err != nil {
			return err
		}
		chat, err := upsertChat(ctx, tx, deviceID, m.Chat, m.SentAt, true)
		if err != nil {
			return err
		}
		inserted, err := insertMessage(ctx, tx, deviceID, chat, &m)
		if err != nil || !inserted {
			return err
		}
		return appendEvent(ctx, tx, deviceID, EventMessageSent, messageSent{
			messageReceived: messageReceived{
				MessageID: m.ID, ChatID: chat.ID, ChatJID: m.Chat.JID, MessageType: m.Type,
			},
			Origin: "pingo", OutboxID: outboxID,
		})
	}))
}

// markSent moves a claimed send to SERVER_ACK. A receipt may have arrived
// first, so the status only moves forward.
func markSent(ctx context.Context, tx pgx.Tx, deviceID, outboxID string) error {
	_, err := tx.Exec(ctx, `
		UPDATE outbox_message SET status = 'SERVER_ACK', failure_reason = NULL, updated_at = now()
		WHERE id = $1 AND device_id = $2 AND status IN ('SENDING', 'UNCERTAIN')`,
		outboxID, deviceID)
	return err
}

// Reschedule puts back a message that certainly did not leave.
func (d *DB) Reschedule(ctx context.Context, outboxID string, at time.Time, reason string) error {
	_, err := d.pool.Exec(ctx, `
		UPDATE outbox_message SET status = 'PENDING', send_after = $2, failure_reason = $3, updated_at = now()
		WHERE id = $1 AND status = 'SENDING'`, outboxID, utc(at), reason)
	return err
}

// EndSend settles a claimed message as FAILED or UNCERTAIN, unless a receipt
// already proved it was delivered.
func (d *DB) EndSend(ctx context.Context, deviceID, outboxID, status, reason string) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		return endSends(ctx, tx, status, reason, `id = $3 AND device_id = $4 AND status = 'SENDING'`,
			outboxID, deviceID)
	}))
}

// RecoverInterrupted runs once at boot, before any worker: a row still SENDING
// belongs to a process that died mid-send, so nobody knows whether it left.
func (d *DB) RecoverInterrupted(ctx context.Context) error {
	return d.inTx(ctx, func(tx pgx.Tx) error {
		return endSends(ctx, tx, OutboxUncertain, "interrupted", `status = 'SENDING'`)
	})
}

// ExpireStale fails what was not sent in time, including for devices that are
// offline and therefore have no worker.
func (d *DB) ExpireStale(ctx context.Context) error {
	return d.inTx(ctx, func(tx pgx.Tx) error {
		return endSends(ctx, tx, OutboxFailed, "expired",
			`status = 'PENDING' AND expires_at <= now()`)
	})
}

func endSends(ctx context.Context, tx pgx.Tx, status, reason, where string, args ...any) error {
	rows, err := tx.Query(ctx, `
		UPDATE outbox_message SET status = $1::message_status, failure_reason = $2, updated_at = now()
		WHERE `+where+`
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

// ApplyReceipt raises the status of what we sent. It only moves forward, and it
// also settles an UNCERTAIN send: the receipt proves it left. (A FAILED one
// stays: WhatsApp rejected it, so no receipt can belong to it.) `at` is when the
// person received or read it.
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
		UPDATE outbox_message SET status = $3::message_status, failure_reason = NULL, updated_at = now()
		WHERE device_id = $1 AND wa_message_id = ANY($2) AND status::text = ANY($4)
		RETURNING id`, deviceID, waIDs, status, from)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	// Also what the owner typed on the phone, which has no row in the queue.
	if _, err := tx.Exec(ctx, `
		UPDATE message SET
			status = $3::message_status,
			delivered_at = COALESCE(delivered_at, $5),
			read_at = CASE WHEN $3 = 'READ' THEN COALESCE(read_at, $5) ELSE read_at END,
			updated_at = now()
		WHERE device_id = $1 AND wa_message_id = ANY($2) AND type = 'OUTBOUND'
		  AND (status IS NULL OR status::text = ANY($4))`,
		deviceID, waIDs, status, from, utc(at)); err != nil {
		return err
	}
	for _, id := range ids {
		if err := appendEvent(ctx, tx, deviceID, EventMessageStatus,
			messageStatus{OutboxID: id, Status: status}); err != nil {
			return err
		}
	}
	return nil
}
