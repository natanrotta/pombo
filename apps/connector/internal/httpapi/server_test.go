package httpapi

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"go.mau.fi/whatsmeow/proto/waE2E"

	"pingo/connector/internal/db"
	"pingo/connector/internal/session"
)

func TestEveryPrivateRouteNeedsTheToken(t *testing.T) {
	handler := New(nil, nil, nil, "right", slog.New(slog.DiscardHandler)).Handler()
	for _, route := range []string{
		"GET /v1/status", "POST /v1/sessions/d/connect", "POST /v1/sessions/d/pause",
		"POST /v1/sessions/d/logout", "GET /v1/sessions/d/pairing", "POST /v1/sessions/d/pairing-code",
		"GET /v1/sessions/d/groups", "POST /v1/sessions/d/resolve", "POST /v1/sessions/d/read",
		"GET /v1/sessions/d/media/m", "GET /v1/anything",
	} {
		method, path, _ := strings.Cut(route, " ")
		for _, header := range []string{"", "right", "Bearer ", "Bearer wrong", "Bearer rightt", "bearer right"} {
			request := httptest.NewRequest(method, path, nil)
			request.Header.Set("Authorization", header)
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request) // a nil manager would panic
			if response.Code != http.StatusUnauthorized {
				t.Errorf("%s with %q: %d", route, header, response.Code)
			}
		}
	}
}

func TestErrorCodes(t *testing.T) {
	for err, want := range map[error]int{
		fmt.Errorf("x: %w", db.ErrNotFound): http.StatusNotFound,
		session.ErrNotConnected:             http.StatusConflict,
		session.ErrTempBanned:               http.StatusConflict,
		session.ErrStopping:                 http.StatusServiceUnavailable,
		errMediaUnavailable:                 http.StatusGone,
		errors.New("surprise"):              http.StatusBadGateway,
	} {
		if status, code := errorCode(err); status != want || code == "" {
			t.Errorf("%v: %d %q", err, status, code)
		}
	}
}

func TestAttachment(t *testing.T) {
	file, mimeType, name := attachment(&waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{
		Mimetype: new("application/pdf"), FileName: new("a.pdf"), FileLength: new(uint64(9)),
	}})
	if file == nil || file.GetFileLength() != 9 || mimeType != "application/pdf" || name != "a.pdf" {
		t.Errorf("got %v, %q, %q", file, mimeType, name)
	}
	// A typed nil would pass the nil check and crash the download.
	if file, _, _ := attachment(&waE2E.Message{Conversation: new("oi")}); file != nil {
		t.Error("a text message has an attachment")
	}
}

func TestIsDigits(t *testing.T) {
	for value, want := range map[string]bool{
		"5511999999999": true, "+5511999999999": false, "1234567": false,
		"1234567890123456": false, "55 11999": false, "": false, "٥٥١١٩٩٩٩٩": false,
	} {
		if got := isDigits(value); got != want {
			t.Errorf("%q: %v", value, got)
		}
	}
}
