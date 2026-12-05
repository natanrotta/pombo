package db

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// EventMessageUpdated is an edit or a delete by the author (MESSAGE_UPDATE_CHANGES).
const EventMessageUpdated = "message.updated"

// Change kinds of EventMessageUpdated.
const (
	ChangeEdited  = "edited"
	ChangeDeleted = "deleted"
)

type messageUpdated struct {
	messageReceived
	Change string `json:"change"`
	// OutboxID is the send that made the change, when Pingo did.
	OutboxID string `json:"outboxId,omitempty"`
}

// MessageChange is what the author did to a message already stored. Outbound
// is the direction of the target. Authors, when set, are who may have written
// it (one person, by phone and by LID): in a group, a member must not change
// another member's message.
type MessageChange struct {
	ChatJID  string
	WaID     string
	Outbound bool
	Authors  []string
	Kind     string
	// Text is the new text of an edit.
	Text string
	At   time.Time
}

// ApplyChange saves an edit or a delete for everyone, with its event, in one
// transaction. A change of a message that is not stored (yet, or any more), or
// an older edit that arrives after a newer one, changes nothing: WhatsApp still
// gets its ack.
func (d *DB) ApplyChange(ctx context.Context, deviceID string, change MessageChange) error {
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		return applyChange(ctx, tx, deviceID, change, "")
	}))
}

// CompleteRevoke records a delete for everyone of ours that WhatsApp accepted:
// the send is done, and the message is emptied as when our phone deletes it.
// change names the message (ChatJID, WaID, At); it is always a delete of ours.
// A message deleted or gone meanwhile only completes the send, and so does a
// redelivery.
func (d *DB) CompleteRevoke(ctx context.Context, deviceID, outboxID string, change MessageChange) error {
	change.Kind, change.Outbound, change.Authors = ChangeDeleted, true, nil
	return ignoreGone(d.inTx(ctx, func(tx pgx.Tx) error {
		if err := markSent(ctx, tx, deviceID, outboxID); err != nil {
			return err
		}
		return applyChange(ctx, tx, deviceID, change, outboxID)
	}))
}

// applyChange ends with the event, the last statement of the transaction.
func applyChange(ctx context.Context, tx pgx.Tx, deviceID string, change MessageChange, outboxID string) error {
	var (
		ref changed
		ok  bool
		err error
	)
	switch change.Kind {
	case ChangeDeleted:
		ref, ok, err = deleteForEveryone(ctx, tx, deviceID, change)
	case ChangeEdited:
		ref, ok, err = edit(ctx, tx, deviceID, change)
	default:
		return errors.New("unknown change")
	}
	if err != nil || !ok {
		return err
	}
	return appendEvent(ctx, tx, deviceID, EventMessageUpdated, messageUpdated{
		messageReceived: messageReceived{
			MessageID: ref.ID, ChatID: ref.ChatID, ChatJID: change.ChatJID, MessageType: ref.Type,
		},
		Change: change.Kind, OutboxID: outboxID,
	})
}

type changed struct{ ID, ChatID, Type string }

func direction(outbound bool) string {
	if outbound {
		return "OUTBOUND"
	}
	return "INBOUND"
}

// target locks the message a change is about, as it is before the change: the
// event names what it was. Nothing when it is not stored, is deleted, or is of
// someone else.
func target(ctx context.Context, tx pgx.Tx, deviceID string, c MessageChange, extra string) (changed, string, bool, error) {
	var (
		ref     changed
		content string
	)
	err := tx.QueryRow(ctx, `
		SELECT m.id, m.chat_id, m.content_type, m.content
		FROM message m JOIN chat c ON c.id = m.chat_id
		WHERE c.device_id = $1 AND c.jid = $2
		  AND m.wa_message_id = $3 AND m.type = $4::message_direction
		  AND (coalesce(cardinality($5::text[]), 0) = 0 OR m.sender_jid = ANY($5))
		  AND m.deleted_at IS NULL AND m.content_type NOT IN ('reaction', 'revoke') `+extra+`
		FOR UPDATE OF m`,
		deviceID, c.ChatJID, c.WaID, direction(c.Outbound), c.Authors, utc(c.At)).
		Scan(&ref.ID, &ref.ChatID, &ref.Type, &content)
	if errors.Is(err, pgx.ErrNoRows) {
		return ref, "", false, nil
	}
	return ref, content, err == nil, err
}

// deleteForEveryone keeps the message in its place, without what it said; its
// file goes with it (the API's media loop deletes the file of a deleted
// message).
func deleteForEveryone(ctx context.Context, tx pgx.Tx, deviceID string, c MessageChange) (changed, bool, error) {
	ref, _, ok, err := target(ctx, tx, deviceID, c, "AND $6::timestamptz IS NOT NULL")
	if err != nil || !ok {
		return ref, false, err
	}
	_, err = tx.Exec(ctx, `
		UPDATE message SET
			content = '{}', content_type = 'system', has_media = false,
			media_mime_type = NULL, media_size = NULL, raw = NULL,
			deleted_at = $2, deleted_scope = 'EVERYONE', updated_at = now()
		WHERE id = $1`, ref.ID, utc(c.At))
	return ref, err == nil, err
}

// edit replaces the text, and keeps the rest of the content as it is. It is
// done here and not with `jsonb_set`: `content` may hold what jsonb refuses.
// The newest edit wins.
func edit(ctx context.Context, tx pgx.Tx, deviceID string, c MessageChange) (changed, bool, error) {
	ref, content, ok, err := target(ctx, tx, deviceID, c, "AND (m.edited_at IS NULL OR m.edited_at < $6)")
	if err != nil || !ok {
		return ref, false, err
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal([]byte(content), &fields); err != nil || fields == nil {
		fields = map[string]json.RawMessage{}
	}
	text, err := json.Marshal(c.Text)
	if err != nil {
		return ref, false, err
	}
	fields["text"] = text
	updated, err := json.Marshal(fields)
	if err != nil {
		return ref, false, err
	}
	_, err = tx.Exec(ctx, `
		UPDATE message SET content = $2, edited_at = $3, updated_at = now() WHERE id = $1`,
		ref.ID, string(updated), utc(c.At))
	return ref, err == nil, err
}

// RecheckAvatar makes the photo of a chat be fetched again soon: WhatsApp said
// it changed. The API's queue `avatar-fetch` takes the chats never checked
// first.
func (d *DB) RecheckAvatar(ctx context.Context, deviceID, jid string) error {
	_, err := d.pool.Exec(ctx, `
		UPDATE chat SET avatar_checked_at = NULL
		WHERE device_id = $1 AND jid = $2 AND avatar_checked_at IS NOT NULL`,
		deviceID, jid)
	return err
}
