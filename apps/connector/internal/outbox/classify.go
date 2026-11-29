package outbox

import (
	"errors"
	"strconv"
	"strings"
	"time"

	"go.mau.fi/whatsmeow"
)

// Outcome says what is known about a send that returned an error.
type Outcome int

const (
	// Ambiguous: it may have left. Sending the same text twice to a person is
	// worse than not sending it, so it is never retried alone.
	Ambiguous Outcome = iota
	// Transient: it certainly did not leave, and may work later.
	Transient
	// Permanent: it did not leave and never will.
	Permanent
	// Restricted: WhatsApp refuses first contacts from this number for now.
	Restricted
)

// Error codes WhatsApp returns in the send ack. Neither affects the session:
// reconnecting or pairing again does not lift them.
const (
	codeReachoutTimelock = 463
	codeMessageCapping   = 475
)

type Failure struct {
	Outcome Outcome
	Reason  string
	Code    int
}

// permanentError is a preparation problem no retry can fix.
type permanentError struct{ reason string }

func (e permanentError) Error() string { return e.reason }

func permanent(reason string) error { return permanentError{reason} }

// ClassifyPrepare reads an error from before the send: nothing has left.
func ClassifyPrepare(err error) Failure {
	if fixed, ok := errors.AsType[permanentError](err); ok {
		return Failure{Outcome: Permanent, Reason: fixed.reason}
	}
	return Failure{Outcome: Transient, Reason: "preparation_failed"}
}

// ClassifySend reads an error from SendMessage. Whatever it does not recognize
// is ambiguous.
func ClassifySend(err error) Failure {
	for target, reason := range map[error]string{
		whatsmeow.ErrRecipientNotOnWhatsApp:   "not_on_whatsapp",
		whatsmeow.ErrNoPermissionInGroup:      "not_allowed_in_group",
		whatsmeow.ErrNotInGroup:               "not_in_group",
		whatsmeow.ErrGroupNotFound:            "group_not_found",
		whatsmeow.ErrUnknownServer:            "invalid_recipient",
		whatsmeow.ErrRecipientADJID:           "invalid_recipient",
		whatsmeow.ErrBroadcastListUnsupported: "invalid_recipient",
	} {
		if errors.Is(err, target) {
			return Failure{Outcome: Permanent, Reason: reason}
		}
	}

	if errors.Is(err, whatsmeow.ErrServerReturnedError) {
		return classifyServerError(serverCode(err))
	}

	// These come from the lookups SendMessage does before it writes the message.
	// One exception: if the socket drops while whatsmeow waits for the answer, it
	// waits up to 5 s for a new one to repeat the frame. If that one is gone too, it
	// returns ErrNotConnected for a message that may have left. Holding every
	// message that certainly did not leave would be worse than that narrow race,
	// and the retry keeps the same id.
	if errors.Is(err, whatsmeow.ErrNotConnected) ||
		errors.Is(err, whatsmeow.ErrNotLoggedIn) ||
		errors.Is(err, whatsmeow.ErrIQTimedOut) ||
		errors.Is(err, whatsmeow.ErrIQDisconnected) {
		return Failure{Outcome: Transient, Reason: "connection_lost"}
	}
	if iq, ok := errors.AsType[*whatsmeow.IQError](err); ok {
		if iq.Code >= 500 || iq.Code == 429 || iq.Code == 408 || iq.Code == 0 {
			return Failure{Outcome: Transient, Reason: "lookup_failed", Code: iq.Code}
		}
		return Failure{Outcome: Permanent, Reason: "lookup_rejected", Code: iq.Code}
	}
	return Failure{Outcome: Ambiguous, Reason: "no_confirmation"}
}

func classifyServerError(code int) Failure {
	switch {
	case code == codeReachoutTimelock:
		return Failure{Outcome: Restricted, Reason: "reachout_timelock", Code: code}
	case code == codeMessageCapping:
		return Failure{Outcome: Restricted, Reason: "new_contact_limit", Code: code}
	case code == 429 || code >= 500:
		return Failure{Outcome: Transient, Reason: "server_busy", Code: code}
	}
	return Failure{Outcome: Permanent, Reason: "rejected_by_whatsapp", Code: code}
}

// serverCode reads the number whatsmeow appends to ErrServerReturnedError.
func serverCode(err error) int {
	text := err.Error()
	code, _ := strconv.Atoi(text[strings.LastIndexByte(text, ' ')+1:])
	return code
}

const maxAttempts = 8

// retryDelay grows from 5 s to 10 min.
func retryDelay(attempts int) time.Duration {
	return min(5*time.Second<<min(max(attempts-1, 0), 10), 10*time.Minute)
}
