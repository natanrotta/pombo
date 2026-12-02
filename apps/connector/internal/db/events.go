package db

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Event types, mirrored by DEVICE_EVENT_TYPES in @pingo/shared-types.
const (
	EventSessionStatus   = "session.status"
	EventMessageReceived = "message.received"
	EventMessageSent     = "message.sent"
	EventMessageStatus   = "message.status"
	EventMessageReaction = "message.reaction"
	EventDeviceAlert     = "device.alert"
)

// appendEvent must be the LAST statement of its transaction: the row lock it
// takes on the stream is what makes `seq` follow the commit order. The API does
// the same for the decisions people take (`appendDeviceEvent`, in
// apps/api/src/core/database): change both together.
//
// The notification wakes the API's workers. Postgres delivers it on the commit.
func appendEvent(ctx context.Context, tx pgx.Tx, deviceID, eventType string, payload any) error {
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	var seq int
	err = tx.QueryRow(ctx, `
		INSERT INTO device_event_stream (device_id, last_seq) VALUES ($1, 1)
		ON CONFLICT (device_id) DO UPDATE SET last_seq = device_event_stream.last_seq + 1
		RETURNING last_seq`, deviceID).Scan(&seq)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO device_event (device_id, seq, type, payload) VALUES ($1, $2, $3, $4)`,
		deviceID, seq, eventType, body)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `SELECT pg_notify('device_events', $1)`, deviceID)
	return err
}

// Alert kinds, mirrored by DEVICE_ALERT_KINDS in @pingo/shared-types.
const (
	AlertSessionStopped = "session_stopped"
	AlertReconnectStorm = "reconnect_storm"
	AlertPhoneInactive  = "phone_inactive"
	AlertOutreachPaused = "outreach_paused"
)

// Alert is something a person should look at.
type Alert struct {
	Kind   string `json:"kind"`
	Reason string `json:"reason,omitempty"`
	Code   int    `json:"code,omitempty"`
	// Until is an RFC 3339 instant, when the condition ends by itself.
	Until string `json:"until,omitempty"`
}

func (d *DB) RaiseAlert(ctx context.Context, deviceID string, alert Alert) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		return appendEvent(ctx, tx, deviceID, EventDeviceAlert, alert)
	}))
}

// ignoreGone swallows what a device or chat deleted meanwhile causes: a row that
// is not found, or a foreign-key error. Failing would make WhatsApp redeliver
// for a device that no longer exists.
func ignoreGone(err error) error {
	var pgErr *pgconn.PgError
	if errors.Is(err, ErrNotFound) || (errors.As(err, &pgErr) && pgErr.Code == "23503") {
		return nil
	}
	return err
}
