package db

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// pairingImportClosed is true once the device's import at pairing ended: it
// finished, failed or the user canceled it. The import happens once; what the
// phone sends later (a reconnect) is not stored, and a cancel is not undone by
// the next chunk.
const pairingImportClosed = `EXISTS (
	SELECT 1 FROM history_sync h
	WHERE h.device_id = w.device_id AND h.trigger = 'PAIRING' AND h.status IN ('DONE', 'FAILED', 'CANCELED'))`

// SyncsHistory reports whether the device was created to import its history
// and that import is still open: then what the phone sends at pairing is
// stored, not only the chats.
func (d *DB) SyncsHistory(ctx context.Context, deviceID string) (bool, error) {
	var syncs bool
	err := d.pool.QueryRow(ctx,
		`SELECT w.sync_history AND NOT `+pairingImportClosed+`
		FROM device_whatsapp w WHERE w.device_id = $1`, deviceID).Scan(&syncs)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, ErrNotFound
	}
	return syncs, err
}

// SaveHistory stores the messages of one chat from the imported history, in
// one transaction. It is not news: no event (so no webhook), received ones are
// already read (no unread count), and the dashboard hears once about the chat
// instead of once per message (`pingo.history_import`, migration
// 20261211100000_history_sync). A message already stored is left as it is.
func (d *DB) SaveHistory(ctx context.Context, deviceID string, chat Chat, messages []Message) error {
	if len(messages) == 0 {
		return nil
	}
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('pingo.history_import', 'on', true)`); err != nil {
			return err
		}
		var newest time.Time
		for _, m := range messages {
			if m.SentAt.After(newest) {
				newest = m.SentAt
			}
		}
		// fromMe: the chat's last inbound time is the seed's business.
		stored, err := upsertChat(ctx, tx, deviceID, chat, newest, true)
		if err != nil {
			return err
		}
		for i := range messages {
			messages[i].Historic = true
			inserted, err := insertMessage(ctx, tx, deviceID, stored, &messages[i])
			if err != nil {
				return err
			}
			if !inserted {
				continue
			}
			// It counts for who waits and who answered, but it is old: it
			// brings no deleted chat back.
			if err := trackChat(ctx, tx, stored.ID, messages[i], false); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `SELECT live_event($1, 'chat.updated', $2, $3, NULL)`,
			stored.AccountID, deviceID, stored.ID)
		return err
	}))
}

// HistoryProgress records where the import asked for at pairing is: the
// percent the phone reports. The first report creates its row (trigger
// PAIRING); 100 ends it. Only for a device created with `sync_history`, never
// while a "sync now" of the device is active, and never again once the import
// at pairing ended (pairingImportClosed).
func (d *DB) HistoryProgress(ctx context.Context, deviceID string, percent uint32) error {
	if percent > 100 {
		percent = 100
	}
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
			SELECT id FROM history_sync
			WHERE device_id = $1 AND trigger = 'PAIRING' AND status IN ('QUEUED', 'RUNNING')
			FOR UPDATE`, deviceID).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			// A device has one active import at most (history_sync_active_key):
			// a "sync now" running already covers it.
			err = tx.QueryRow(ctx, `
				INSERT INTO history_sync (id, account_id, device_id, trigger, status, total, started_at, updated_at)
				SELECT gen_random_uuid(), d.account_id, d.id, 'PAIRING', 'RUNNING', 100, now(), now()
				FROM device d JOIN device_whatsapp w ON w.device_id = d.id
				WHERE d.id = $1 AND w.sync_history AND NOT `+pairingImportClosed+`
				ON CONFLICT (device_id) WHERE status IN ('QUEUED', 'RUNNING') DO NOTHING
				RETURNING id`, deviceID).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			UPDATE history_sync SET
				done = GREATEST(done, $2),
				status = CASE WHEN GREATEST(done, $2) >= 100 THEN 'DONE' ELSE status END::history_sync_status,
				finished_at = CASE WHEN GREATEST(done, $2) >= 100 THEN now() END,
				updated_at = now()
			WHERE id = $1`, id, int32(percent))
		return err
	}))
}

// Oldest is the oldest stored message of a chat: a request for older history
// starts from it.
type Oldest struct {
	ChatJID string
	WaID    string
	FromMe  bool
	At      time.Time
}

// OldestMessage returns ErrNotFound when the chat has no message from WhatsApp.
func (d *DB) OldestMessage(ctx context.Context, deviceID, chatJID string) (Oldest, error) {
	oldest := Oldest{ChatJID: chatJID}
	err := d.pool.QueryRow(ctx, `
		SELECT m.wa_message_id, m.type = 'OUTBOUND', m.occurred_at
		FROM chat c JOIN message m ON m.chat_id = c.id
		WHERE c.device_id = $1 AND c.jid = $2 AND m.wa_message_id IS NOT NULL
		ORDER BY m.occurred_at, m.id
		LIMIT 1`, deviceID, chatJID).Scan(&oldest.WaID, &oldest.FromMe, &oldest.At)
	if errors.Is(err, pgx.ErrNoRows) {
		return oldest, ErrNotFound
	}
	return oldest, err
}
