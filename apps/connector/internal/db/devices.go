package db

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"pingo/connector/internal/policy"
)

// ErrNotFound means the row does not exist (any more).
var ErrNotFound = errors.New("not found")

// Device is the part of a device the connector works with. Every query goes
// through device_whatsapp, so an official device does not exist here.
type Device struct {
	ID              string
	WaJID           string
	Status          policy.Status
	StatusReason    string
	ResumeAt        time.Time
	PhoneLastSeenAt time.Time
	// SyncHistory makes a pairing ask the phone for the last 90 days.
	SyncHistory bool
	// RecentConnections is only filled by DevicesToResume.
	RecentConnections []time.Time
}

const deviceColumns = `device_id, COALESCE(wa_jid, ''), status::text, COALESCE(status_reason, ''),
	resume_at, phone_last_seen_at, sync_history`

func scanDevice(row pgx.Row) (Device, error) {
	var device Device
	var resumeAt, seenAt *time.Time
	err := row.Scan(&device.ID, &device.WaJID, &device.Status, &device.StatusReason, &resumeAt, &seenAt, &device.SyncHistory)
	if errors.Is(err, pgx.ErrNoRows) {
		return device, ErrNotFound
	}
	if resumeAt != nil {
		device.ResumeAt = *resumeAt
	}
	if seenAt != nil {
		device.PhoneLastSeenAt = *seenAt
	}
	return device, err
}

func (d *DB) FindDevice(ctx context.Context, id string) (Device, error) {
	return scanDevice(d.pool.QueryRow(ctx,
		"SELECT "+deviceColumns+" FROM device_whatsapp WHERE device_id = $1", id))
}

// DevicesToResume lists every session that should be up. The intent
// (auto_connect) decides, not the last status: a session that was in the middle
// of a reconnect when the process died must come back too. Each one comes with
// its connections after `since` (`recent_connections`), oldest first.
func (d *DB) DevicesToResume(ctx context.Context, since time.Time) ([]Device, error) {
	rows, err := d.pool.Query(ctx, "SELECT "+deviceColumns+`,
		ARRAY(SELECT t FROM unnest(COALESCE(recent_connections, '{}')) t WHERE t > $1 ORDER BY t)
		FROM device_whatsapp WHERE auto_connect AND wa_jid IS NOT NULL`, since.UTC())
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Device, error) {
		var device Device
		var resumeAt, seenAt *time.Time
		if err := row.Scan(&device.ID, &device.WaJID, &device.Status, &device.StatusReason,
			&resumeAt, &seenAt, &device.SyncHistory, &device.RecentConnections); err != nil {
			return device, err
		}
		if resumeAt != nil {
			device.ResumeAt = *resumeAt
		}
		if seenAt != nil {
			device.PhoneLastSeenAt = *seenAt
		}
		return device, nil
	})
}

// LinkedJIDs returns every companion JID a device refers to.
func (d *DB) LinkedJIDs(ctx context.Context) (map[string]bool, error) {
	rows, err := d.pool.Query(ctx, "SELECT wa_jid FROM device_whatsapp WHERE wa_jid IS NOT NULL")
	if err != nil {
		return nil, err
	}
	jids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, err
	}
	linked := make(map[string]bool, len(jids))
	for _, jid := range jids {
		linked[jid] = true
	}
	return linked, nil
}

// SettleStale fixes statuses a crash left behind on devices nobody resumes.
func (d *DB) SettleStale(ctx context.Context) error {
	rows, err := d.pool.Query(ctx, `
		SELECT device_id FROM device_whatsapp
		WHERE status IN ('CONNECTING', 'QR_PENDING', 'CONNECTED')
		  AND NOT (auto_connect AND wa_jid IS NOT NULL)`)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := d.SetStatus(ctx, id, StatusChange{
			Status: policy.Disconnected, Reason: "connector_restarted",
		}); err != nil {
			return err
		}
	}
	return nil
}

// StatusChange is one transition of a session.
type StatusChange struct {
	Status   policy.Status
	Reason   string
	Code     int
	ResumeAt time.Time
	// Identifier is the paired phone, known once connected.
	Identifier string
	// AutoConnect changes the intent when set.
	AutoConnect *bool
	// Unlink forgets the companion JID: its keys are gone.
	Unlink bool
	// Alert raises an alert in the same transaction.
	Alert *Alert
}

// maxRecentConnections is how many connections a session remembers for the
// reconnect-storm breaker (`recent_connections`): more than StormMax.
const maxRecentConnections = "32"

// SetStatus writes the state and its event together; a connection is also
// remembered in `recent_connections`, newest first. A device deleted meanwhile
// is not an error.
func (d *DB) SetStatus(ctx context.Context, deviceID string, change StatusChange) error {
	var code *int
	if change.Code != 0 {
		code = &change.Code
	}
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE device d SET identifier = COALESCE($2, d.identifier), updated_at = now()
			FROM device_whatsapp w
			WHERE d.id = $1 AND w.device_id = d.id`,
			deviceID, nullable(change.Identifier))
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE device_whatsapp SET
				status = $2::device_status,
				status_reason = $3,
				status_code = $4,
				status_changed_at = now(),
				resume_at = $5,
				auto_connect = COALESCE($6, auto_connect),
				wa_jid = CASE WHEN $7 THEN NULL ELSE wa_jid END,
				last_connected_at = CASE WHEN $2 = 'CONNECTED' THEN now() ELSE last_connected_at END,
				recent_connections = CASE WHEN $2 = 'CONNECTED'
					THEN (ARRAY[now()::timestamp(3)] || COALESCE(recent_connections, '{}'))[1:`+maxRecentConnections+`]
					ELSE recent_connections END,
				updated_at = now()
			WHERE device_id = $1`,
			deviceID, string(change.Status), nullable(change.Reason), code,
			nullableTime(change.ResumeAt), change.AutoConnect, change.Unlink); err != nil {
			return err
		}
		if err := appendEvent(ctx, tx, deviceID, EventSessionStatus, sessionStatus{
			Status: string(change.Status), Reason: change.Reason, Code: change.Code,
			Identifier: change.Identifier,
		}); err != nil {
			return err
		}
		if change.Alert != nil {
			return appendEvent(ctx, tx, deviceID, EventDeviceAlert, *change.Alert)
		}
		return nil
	}))
}

type sessionStatus struct {
	Status     string `json:"status"`
	Reason     string `json:"reason,omitempty"`
	Code       int    `json:"code,omitempty"`
	Identifier string `json:"identifier,omitempty"`
}

// LinkJID records the companion JID. It runs while pairing is still in
// progress, so a missing device must refuse the pairing.
func (d *DB) LinkJID(ctx context.Context, deviceID, jid string) error {
	tag, err := d.pool.Exec(ctx, `
		UPDATE device_whatsapp SET wa_jid = $2, phone_last_seen_at = now(), updated_at = now()
		WHERE device_id = $1`, deviceID, jid)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

func (d *DB) SetAutoConnect(ctx context.Context, deviceID string, on bool) error {
	tag, err := d.pool.Exec(ctx,
		"UPDATE device_whatsapp SET auto_connect = $2, updated_at = now() WHERE device_id = $1", deviceID, on)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

func (d *DB) TouchPhone(ctx context.Context, deviceID string, seen time.Time) error {
	_, err := d.pool.Exec(ctx, `
		UPDATE device_whatsapp SET phone_last_seen_at = GREATEST(phone_last_seen_at, $2), updated_at = now()
		WHERE device_id = $1`, deviceID, utc(seen))
	return err
}

// PauseOutreach stops first contacts until the given time. It never shortens a
// pause, and alerts only when one begins: while it lasts, every refused send
// would report it again.
func (d *DB) PauseOutreach(ctx context.Context, deviceID string, until time.Time, reason string, code int) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		var alreadyPaused bool
		err := tx.QueryRow(ctx, `
			WITH previous AS (
				SELECT COALESCE(outreach_paused_until > now(), false) AS paused
				FROM device_whatsapp WHERE device_id = $1 FOR UPDATE)
			UPDATE device_whatsapp
			SET outreach_paused_until = GREATEST(outreach_paused_until, $2), updated_at = now()
			FROM previous WHERE device_id = $1
			RETURNING previous.paused`, deviceID, utc(until)).Scan(&alreadyPaused)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && alreadyPaused) {
			return nil
		}
		if err != nil {
			return err
		}
		return appendEvent(ctx, tx, deviceID, EventDeviceAlert, Alert{
			Kind: AlertOutreachPaused, Reason: reason, Code: code,
			Until: utc(until).Format(time.RFC3339),
		})
	}))
}

// ResumeOutreach lifts the pause when WhatsApp says the restriction ended.
func (d *DB) ResumeOutreach(ctx context.Context, deviceID string) error {
	_, err := d.pool.Exec(ctx, `
		UPDATE device_whatsapp SET outreach_paused_until = NULL, updated_at = now()
		WHERE device_id = $1 AND outreach_paused_until IS NOT NULL`, deviceID)
	return err
}
