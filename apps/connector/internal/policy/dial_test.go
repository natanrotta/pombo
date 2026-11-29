package policy

import (
	"errors"
	"fmt"
	"net"
	"testing"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/socket"
)

func TestClassifyDial(t *testing.T) {
	status := func(code int) error {
		var refused socket.ErrWithStatusCode
		refused.StatusCode = code
		return fmt.Errorf("%w: %w", socket.ErrDialFailed, refused)
	}
	for name, test := range map[string]struct {
		err    error
		capped bool
		code   int
	}{
		"no network":          {err: &net.OpError{Op: "dial", Err: errors.New("no route")}},
		"dial failed":         {err: fmt.Errorf("%w: dns", socket.ErrDialFailed)},
		"handshake timeout":   {err: whatsmeow.ErrHandshakeTimeout},
		"server error":        {err: status(503)},
		"request timeout":     {err: status(408)},
		"forbidden":           {err: status(403), capped: true, code: 403},
		"too many requests":   {err: status(429), capped: true, code: 429},
		"anything unforeseen": {err: errors.New("bad handshake"), capped: true},
	} {
		t.Run(name, func(t *testing.T) {
			got := ClassifyDial(test.err)
			if got.Action != Retry || got.Unknown != test.capped || got.Code != test.code {
				t.Errorf("got %+v", got)
			}
		})
	}
}
