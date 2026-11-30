// Package outbox sends what the API queued. There is one worker per device, and
// it is the only code that sends.
package outbox

import (
	"context"
	"encoding/json"
	"log/slog"
	"math/rand/v2"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"google.golang.org/protobuf/proto"

	"pingo/connector/internal/crypt"
	"pingo/connector/internal/db"
	"pingo/connector/internal/wa"
)

// Pace is the rhythm of a device. It runs here, and not when a message is
// queued, because only the sender knows when the session is up: dates computed
// at enqueue would release a burst after an outage.
type Pace struct {
	GapMin, GapMax time.Duration
	PerMinute      int
	// Typing shows "typing…" before a text. It is cosmetic: there is no evidence
	// that it protects the number.
	Typing bool
	// OutreachPause is how long first contacts stop after WhatsApp refuses one.
	OutreachPause time.Duration
}

// Session is the live side of a device.
type Session interface {
	// Client returns the client only while it is connected and logged in.
	Client() *whatsmeow.Client
}

type Store interface {
	ClaimNext(ctx context.Context, deviceID, newWaID string) (*db.OutboxItem, error)
	CompleteSend(ctx context.Context, deviceID, outboxID string, m db.Message) error
	Reschedule(ctx context.Context, outboxID string, at time.Time, reason string) error
	EndSend(ctx context.Context, deviceID, outboxID, status, reason string) error
	PauseOutreach(ctx context.Context, deviceID string, until time.Time, reason string, code int) error
	FindMessage(ctx context.Context, deviceID, id string) (db.StoredMessage, error)
}

const (
	pollInterval = time.Second
	claimTimeout = 5 * time.Second
	// sendTimeout covers the media transfer and whatsmeow's own wait for the ack.
	sendTimeout = 3 * time.Minute
)

type Worker struct {
	deviceID string
	session  Session
	store    Store
	box      *crypt.Box
	fetcher  *Fetcher
	pace     Pace
	log      *slog.Logger

	nextAt time.Time
	sent   []time.Time
}

func NewWorker(
	deviceID string, session Session, store Store, box *crypt.Box, fetcher *Fetcher, pace Pace, log *slog.Logger,
) *Worker {
	return &Worker{
		deviceID: deviceID, session: session, store: store, box: box,
		fetcher: fetcher, pace: pace, log: log,
	}
}

// Run sends until the context ends. A send already in progress is finished, not
// cut: cutting it would leave its outcome unknown.
func (w *Worker) Run(ctx context.Context) {
	// The pace is not stored. Waiting a full gap first keeps a process that
	// restarts again and again from sending faster than it should.
	w.nextAt = time.Now().Add(w.pace.GapMax)
	for sleep(ctx, w.delay(time.Now())) {
		if err := w.step(ctx); err != nil && ctx.Err() == nil {
			w.log.Error("outbox step failed", "error", err)
		}
	}
}

func (w *Worker) step(ctx context.Context) error {
	client := w.session.Client()
	if client == nil {
		return nil
	}
	// Not cut by a shutdown: a claim that was saved but never seen would leave the
	// row as SENDING, and then as uncertain, though nothing was sent.
	claimCtx, cancelClaim := context.WithTimeout(context.WithoutCancel(ctx), claimTimeout)
	item, err := w.store.ClaimNext(claimCtx, w.deviceID, client.GenerateMessageID())
	cancelClaim()
	if err != nil || item == nil {
		return err
	}
	// From here on the row is SENDING: its outcome must be recorded even if the
	// process is shutting down.
	sendCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), sendTimeout)
	defer cancel()

	sent, failure := w.send(sendCtx, client, item)
	w.paced(time.Now())
	if failure == nil {
		saved := w.persist(ctx, func(ctx context.Context) error {
			return w.store.CompleteSend(ctx, w.deviceID, item.ID, *sent)
		})
		if saved {
			return nil
		}
		// It was sent, so it must never be sent again.
		failure = &Failure{Outcome: Ambiguous, Reason: "not_recorded"}
	}
	w.log.Warn("send failed", "outboxId", item.ID, "attempt", item.Attempts,
		"reason", failure.Reason, "code", failure.Code)
	w.settle(ctx, item, *failure)
	return nil
}

func (w *Worker) send(
	ctx context.Context, client *whatsmeow.Client, item *db.OutboxItem,
) (*db.Message, *Failure) {
	var out Outgoing
	plain, err := w.box.Open(w.deviceID, item.Content)
	if err == nil {
		err = json.Unmarshal(plain, &out)
	}
	if err != nil {
		return nil, &Failure{Outcome: Permanent, Reason: "invalid_content"}
	}
	to, err := types.ParseJID(item.ToJID)
	if err != nil || !wa.IsConversation(to) {
		return nil, &Failure{Outcome: Permanent, Reason: "invalid_recipient"}
	}

	message, err := w.build(ctx, client, to, item.Type, out)
	if err != nil {
		failure := ClassifyPrepare(err)
		return nil, &failure
	}
	if w.pace.Typing && item.Type == "text" {
		w.showTyping(ctx, client, to, out.Text)
	}
	response, err := client.SendMessage(ctx, to, message, whatsmeow.SendRequestExtra{ID: item.WaID})
	if err != nil {
		failure := ClassifySend(err)
		return nil, &failure
	}
	sent, err := w.record(ctx, client, to, message, response)
	if err != nil {
		// It was sent. Losing our own copy is not a reason to say otherwise, but
		// the row cannot be completed without it; a receipt will settle it.
		w.log.Error("could not record a sent message", "outboxId", item.ID, "error", err)
		return nil, &Failure{Outcome: Ambiguous, Reason: "not_recorded"}
	}
	return sent, nil
}

func (w *Worker) record(
	ctx context.Context, client *whatsmeow.Client, to types.JID,
	message *waE2E.Message, response whatsmeow.SendResponse,
) (*db.Message, error) {
	chat, err := wa.CanonicalChat(ctx, client.Store.LIDs, response.Chat, to)
	if err != nil {
		return nil, err
	}
	raw, err := proto.Marshal(message)
	if err != nil {
		return nil, err
	}
	kind, content, _ := wa.Extract(message)
	sender := response.Sender
	if sender.IsEmpty() {
		sender = client.Store.GetJID()
	}
	return Seal(w.box, w.deviceID, db.Message{
		Chat: chat, WaID: response.ID, SenderJID: sender.ToNonAD().String(),
		FromMe: true, Type: kind, SentAt: response.Timestamp,
	}, content, raw)
}

// Seal fills in what comes from the content of a message: its encrypted columns,
// and what must be found without opening them.
func Seal(box *crypt.Box, deviceID string, m db.Message, content wa.Content, raw []byte) (*db.Message, error) {
	body, err := json.Marshal(content)
	if err != nil {
		return nil, err
	}
	if m.Content, err = box.Seal(deviceID, body); err != nil {
		return nil, err
	}
	if m.Raw, err = box.Seal(deviceID, raw); err != nil {
		return nil, err
	}
	if media := content.Media; media != nil {
		m.HasMedia, m.MediaMime, m.MediaSize = true, media.MimeType, media.SizeBytes
	}
	m.ReplyToWaID = content.QuotedWaMessageID
	if content.Reaction != nil {
		m.ReplyToWaID = content.Reaction.TargetWaMessageID
	}
	return &m, nil
}

func (w *Worker) settle(ctx context.Context, item *db.OutboxItem, failure Failure) {
	end := func(status, reason string) {
		w.persist(ctx, func(ctx context.Context) error {
			return w.store.EndSend(ctx, w.deviceID, item.ID, status, reason)
		})
	}
	switch failure.Outcome {
	case Transient:
		if item.Attempts >= maxAttempts {
			end(db.OutboxFailed, failure.Reason)
			return
		}
		at := time.Now().Add(retryDelay(item.Attempts))
		w.persist(ctx, func(ctx context.Context) error {
			return w.store.Reschedule(ctx, item.ID, at, failure.Reason)
		})
	case Restricted:
		// The pause goes first: the next claim must already see it.
		until := time.Now().Add(w.pace.OutreachPause)
		w.persist(ctx, func(ctx context.Context) error {
			return w.store.PauseOutreach(ctx, w.deviceID, until, failure.Reason, failure.Code)
		})
		end(db.OutboxFailed, failure.Reason)
	case Permanent:
		end(db.OutboxFailed, failure.Reason)
	default:
		end(db.OutboxUncertain, failure.Reason)
	}
}

// persist keeps trying to write the outcome of a send, because it exists
// nowhere else. Meanwhile this device sends nothing, which is right: with the
// database down nothing could be claimed either. During a shutdown it gives up
// after a few tries, and the row becomes UNCERTAIN at the next boot. It returns
// false when Postgres refuses the data itself, as trying again would never end.
func (w *Worker) persist(ctx context.Context, write func(context.Context) error) (saved bool) {
	for attempt := 1; ; attempt++ {
		writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		err := write(writeCtx)
		cancel()
		if err == nil {
			return true
		}
		w.log.Error("could not record the outcome of a send", "attempt", attempt, "error", err)
		if db.IsPermanent(err) {
			return false
		}
		if ctx.Err() != nil && attempt >= 3 {
			return true // the next boot settles it
		}
		time.Sleep(min(time.Duration(attempt)*500*time.Millisecond, 10*time.Second))
	}
}

func (w *Worker) showTyping(ctx context.Context, client *whatsmeow.Client, to types.JID, text string) {
	if client.SendChatPresence(ctx, to, types.ChatPresenceComposing, types.ChatPresenceMediaText) != nil {
		return
	}
	sleep(ctx, min(time.Duration(len(text))*30*time.Millisecond, 4*time.Second))
}

// paced schedules the earliest next send.
func (w *Worker) paced(now time.Time) {
	w.sent = append(w.sent, now)
	if extra := len(w.sent) - w.pace.PerMinute; extra > 0 {
		w.sent = w.sent[extra:]
	}
	gap := w.pace.GapMin
	if spread := w.pace.GapMax - w.pace.GapMin; spread > 0 {
		gap += rand.N(spread)
	}
	w.nextAt = now.Add(gap)
	if len(w.sent) == w.pace.PerMinute {
		if free := w.sent[0].Add(time.Minute); free.After(w.nextAt) {
			w.nextAt = free
		}
	}
}

func (w *Worker) delay(now time.Time) time.Duration {
	if wait := w.nextAt.Sub(now); wait > 0 {
		return wait
	}
	return pollInterval
}

func sleep(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
