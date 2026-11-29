package policy

import (
	"testing"
	"time"

	"go.mau.fi/whatsmeow/types/events"
)

var now = time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)

func TestClassify(t *testing.T) {
	cases := []struct {
		name  string
		event any
		want  Decision
	}{
		{"transient drop", &events.Disconnected{},
			Decision{Status: Connecting, Action: Retry, Reason: "connection_lost"}},
		{"dead keepalive", &events.KeepAliveTimeout{LastSuccess: now.Add(-KeepAliveLimit)},
			Decision{Status: Connecting, Action: Retry, Reason: "keepalive_timeout"}},
		{"515 after pairing", &events.ManualLoginReconnect{},
			Decision{Status: Connecting, Action: RetryNow, Reason: "paired", Code: 515}},
		{"replaced never reconnects", &events.StreamReplaced{},
			Decision{Status: Replaced, Action: Stop, Reason: "replaced", Code: 440}},
		{"unlinked on the phone", &events.LoggedOut{Reason: events.ConnectFailureLoggedOut},
			Decision{Status: LoggedOut, Action: Stop, Unpaired: true, Reason: "logged_out", Code: 401}},
		{"account locked", &events.LoggedOut{Reason: events.ConnectFailureMainDeviceGone},
			Decision{Status: LoggedOut, Action: Stop, Unpaired: true, Reason: "account_locked", Code: 403}},
		{"banned", &events.LoggedOut{Reason: events.ConnectFailureUnknownLogout},
			Decision{Status: Banned, Action: Stop, Unpaired: true, Reason: "banned", Code: 406}},
		{"temporary ban waits for its end", &events.TemporaryBan{Code: 101, Expire: time.Hour},
			Decision{Status: TempBanned, Action: Wait, Wait: time.Hour, Reason: "temporary_ban", Code: 101}},
		{"temporary ban with no end", &events.TemporaryBan{Code: 102},
			Decision{Status: TempBanned, Action: Wait, Wait: DefaultBanWait, Reason: "temporary_ban", Code: 102}},
		{"outdated client never loops", &events.ClientOutdated{},
			Decision{Status: ClientOutdated, Action: Stop, Reason: "client_outdated", Code: 405}},
		{"unmapped failure is capped", &events.ConnectFailure{Reason: 409},
			Decision{Status: Connecting, Action: Retry, Unknown: true, Reason: "connect_failure", Code: 409}},
		{"unmapped stream error is capped", &events.StreamError{Code: "479"},
			Decision{Status: Connecting, Action: Retry, Unknown: true, Reason: "stream_error", Code: 479}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := Classify(tc.event, now)
			if !ok || got != tc.want {
				t.Fatalf("got %+v (%v), want %+v", got, ok, tc.want)
			}
		})
	}
}

func TestClassifyIgnoresTheRest(t *testing.T) {
	for _, event := range []any{
		&events.Message{}, &events.Receipt{}, &events.Connected{}, nil,
		// A single missed ping is not a dead socket.
		&events.KeepAliveTimeout{LastSuccess: now.Add(-30 * time.Second)},
	} {
		if _, ok := Classify(event, now); ok {
			t.Errorf("%T produced a decision", event)
		}
	}
}
