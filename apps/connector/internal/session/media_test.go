package session

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCappedTransport(t *testing.T) {
	const limit = 10
	for name, test := range map[string]struct {
		size     int
		chunked  bool
		tooLarge bool
	}{
		"smaller":              {size: 9},
		"exactly the limit":    {size: limit},
		"declared too large":   {size: limit + 1, tooLarge: true},
		"undeclared, fits":     {size: limit, chunked: true},
		"undeclared too large": {size: 1 << 20, chunked: true, tooLarge: true},
	} {
		t.Run(name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				if test.chunked {
					w.(http.Flusher).Flush() // no Content-Length
				}
				_, _ = io.WriteString(w, strings.Repeat("x", test.size))
			}))
			defer server.Close()
			client := &http.Client{Transport: cappedTransport{base: http.DefaultTransport, limit: limit}}

			resp, err := client.Get(server.URL)
			var data []byte
			if err == nil {
				data, err = io.ReadAll(resp.Body)
				_ = resp.Body.Close()
			}

			if errors.Is(err, ErrMediaTooLarge) != test.tooLarge || (err != nil && !test.tooLarge) {
				t.Fatalf("err = %v", err)
			}
			if len(data) > limit || (!test.tooLarge && len(data) != test.size) {
				t.Fatalf("read %d bytes", len(data))
			}
		})
	}
}
