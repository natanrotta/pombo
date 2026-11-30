// Package policy decides what a WhatsApp connection event means. It has no I/O,
// so the rule that keeps a number alive (or stops hammering a dead one) is
// tested without a socket.
package policy

import (
	"context"
	"errors"
	"net"
	"net/http"
	"strconv"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/socket"
	"go.mau.fi/whatsmeow/types/events"
)

// Status mirrors the Prisma enum `device_status`.
type Status string

const (
	Disconnected   Status = "DISCONNECTED"
	Connecting     Status = "CONNECTING"
	QRPending      Status = "QR_PENDING"
	Connected      Status = "CONNECTED"
	LoggedOut      Status = "LOGGED_OUT"
	Replaced       Status = "REPLACED"
	TempBanned     Status = "TEMP_BANNED"
	Banned         Status = "BANNED"
	ClientOutdated Status = "CLIENT_OUTDATED"
	NeedsOperator  Status = "NEEDS_OPERATOR"
)

type Action int

const (
	// Retry reconnects when the Governor allows it.
	Retry Action = iota
	// RetryNow reconnects at once: the drop was expected.
	RetryNow
	// Wait reconnects once, after Decision.Wait.
	Wait
	// Stop never reconnects by itself.
	Stop
)

type Decision struct {
	Status Status
	Action Action
	Reason string
	// Code is WhatsApp's own code, 0 when there is none.
	Code int
	Wait time.Duration
	// Unknown marks a cause nobody has mapped. It may be a corrupt session, so
	// its retries are capped instead of endless.
	Unknown bool
	// Unpaired: the keys are gone and the number must be linked again.
	Unpaired bool
}

const (
	// KeepAliveLimit: past this without an answer the socket is dead, even if TCP
	// has not noticed yet.
	KeepAliveLimit = 150 * time.Second
	// DefaultBanWait applies when WhatsApp does not say how long the ban lasts.
	DefaultBanWait = 24 * time.Hour
)

// Classify maps a whatsmeow event to a decision. The second value is false when
// the event says nothing about the connection.
func Classify(event any, now time.Time) (Decision, bool) {
	switch e := event.(type) {
	case *events.Disconnected:
		return Decision{Status: Connecting, Action: Retry, Reason: "connection_lost"}, true

	case *events.KeepAliveTimeout:
		if now.Sub(e.LastSuccess) < KeepAliveLimit {
			return Decision{}, false
		}
		return Decision{Status: Connecting, Action: Retry, Reason: "keepalive_timeout"}, true

	case *events.ManualLoginReconnect:
		return Decision{Status: Connecting, Action: RetryNow, Reason: "paired", Code: 515}, true

	case *events.StreamReplaced:
		// Another socket opened with these keys. Reconnecting would kick it out,
		// it would kick us back, and the loop itself is a ban risk.
		return Decision{Status: Replaced, Action: Stop, Reason: "replaced", Code: 440}, true

	case *events.LoggedOut:
		return loggedOut(e.Reason), true

	case *events.TemporaryBan:
		wait := e.Expire
		if wait <= 0 {
			wait = DefaultBanWait
		}
		return Decision{
			Status: TempBanned, Action: Wait, Wait: wait,
			Reason: "temporary_ban", Code: int(e.Code),
		}, true

	case *events.ClientOutdated:
		return Decision{Status: ClientOutdated, Action: Stop, Reason: "client_outdated", Code: 405}, true

	case *events.ConnectFailure:
		return Decision{
			Status: Connecting, Action: Retry, Unknown: true,
			Reason: "connect_failure", Code: int(e.Reason),
		}, true

	case *events.StreamError:
		code, _ := strconv.Atoi(e.Code)
		return Decision{
			Status: Connecting, Action: Retry, Unknown: true,
			Reason: "stream_error", Code: code,
		}, true
	}
	return Decision{}, false
}

// ClassifyDial maps an error from opening the connection. A network or server
// problem passes, and is retried for as long as it takes. Anything else, such as
// a refused handshake, may never pass: its retries are capped.
func ClassifyDial(err error) Decision {
	decision := Decision{Status: Connecting, Action: Retry, Reason: "network_unavailable"}
	var refused socket.ErrWithStatusCode
	if errors.As(err, &refused) {
		if refused.StatusCode < 500 && refused.StatusCode != http.StatusRequestTimeout {
			decision.Reason, decision.Code, decision.Unknown = "connect_failure", refused.StatusCode, true
		}
		return decision
	}
	var netErr net.Error
	if errors.Is(err, socket.ErrDialFailed) || errors.Is(err, socket.ErrSocketClosed) ||
		errors.Is(err, whatsmeow.ErrHandshakeTimeout) || errors.Is(err, context.DeadlineExceeded) ||
		errors.As(err, &netErr) {
		return decision
	}
	decision.Reason, decision.Unknown = "connect_failure", true
	return decision
}

func loggedOut(reason events.ConnectFailureReason) Decision {
	decision := Decision{
		Status: LoggedOut, Action: Stop, Unpaired: true,
		Reason: "logged_out", Code: int(reason),
	}
	switch reason {
	case events.ConnectFailureMainDeviceGone: // "LOCKED" in WhatsApp Web
		decision.Reason = "account_locked"
	case events.ConnectFailureUnknownLogout: // "BANNED" in WhatsApp Web
		decision.Status = Banned
		decision.Reason = "banned"
	}
	return decision
}
