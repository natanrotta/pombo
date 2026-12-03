package httpapi

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"google.golang.org/protobuf/proto"

	"pingo/connector/internal/db"
	"pingo/connector/internal/session"
	"pingo/connector/internal/wa"
)

func TestEveryPrivateRouteNeedsTheToken(t *testing.T) {
	handler := New(nil, nil, "right", slog.New(slog.DiscardHandler)).Handler()
	for _, route := range []string{
		"GET /v1/status", "POST /v1/sessions/d/connect", "POST /v1/sessions/d/pause",
		"POST /v1/sessions/d/logout", "GET /v1/sessions/d/pairing", "POST /v1/sessions/d/pairing-code",
		"GET /v1/sessions/d/groups", "POST /v1/sessions/d/resolve", "POST /v1/sessions/d/read",
		"GET /v1/sessions/d/media/m", "POST /v1/sessions/d/avatar", "POST /v1/sessions/d/history",
		"GET /v1/sessions/d/me", "GET /v1/sessions/d/me/avatar",
		"GET /v1/anything",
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
		errAvatarTooLarge:                   http.StatusRequestEntityTooLarge,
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

func TestMediaReadsBothFormsOfTheRawMessage(t *testing.T) {
	databaseURL := os.Getenv("CONNECTOR_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("CONNECTOR_TEST_DATABASE_URL is not set")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	dsn, err := db.DSN(databaseURL, "")
	must(err)
	conn, err := pgx.Connect(t.Context(), dsn)
	must(err)
	database, err := db.Open(t.Context(), databaseURL)
	must(err)
	// One id for every row.
	id := uuid.NewString()
	t.Cleanup(func() {
		_, _ = conn.Exec(context.Background(), `DELETE FROM account WHERE id = $1`, id)
		_ = conn.Close(context.Background())
		database.Close()
	})
	for _, sql := range []string{
		`INSERT INTO account (id, name, updated_at) VALUES ($1, 'media test', now())`,
		`INSERT INTO device (id, account_id, name, signing_secret, updated_at) VALUES ($1, $1, 'test', 's', now())`,
		`INSERT INTO device_whatsapp (device_id) VALUES ($1)`,
		`INSERT INTO chat (id, account_id, device_id, jid) VALUES ($1, $1, $1, 'a@lid')`,
		`INSERT INTO message (id, account_id, device_id, chat_id, type, content_type, content, raw,
			wa_message_id, sender_jid, occurred_at)
		VALUES ($1, $1, $1, $1, 'INBOUND', 'image', '{}', '', $1, 'a@lid', now())`,
	} {
		_, err := conn.Exec(t.Context(), sql, id)
		must(err)
	}
	server := New(nil, database, "token", slog.New(slog.DiscardHandler))
	media := func(raw string) error {
		t.Helper()
		_, err := conn.Exec(t.Context(), `UPDATE message SET raw = $2 WHERE id = $1`, id, raw)
		must(err)
		httpRequest := httptest.NewRequest(http.MethodGet, "/", nil)
		httpRequest.SetPathValue("messageID", id)
		_, err = server.media(t.Context(), request{Request: httpRequest, id: id})
		return err
	}

	// Too large on purpose: it is refused after the message is read, and before
	// anything needs a connection.
	tooLarge, err := proto.Marshal(&waE2E.Message{ImageMessage: &waE2E.ImageMessage{
		FileLength: new(uint64(session.MaxMediaBytes) + 1),
	}})
	must(err)
	readable := wa.EncodeRaw(tooLarge)
	exact := "pb:" + base64.StdEncoding.EncodeToString(tooLarge)
	if readable[0] != '{' {
		t.Fatalf("not readable: %s", readable)
	}
	for _, raw := range []string{readable, exact} {
		if err := media(raw); !errors.Is(err, session.ErrMediaTooLarge) {
			t.Errorf("%s: %v", raw, err)
		}
	}
	if err := media(`{"conversation":"oi"}`); !errors.Is(err, db.ErrNotFound) {
		t.Errorf("without a file: %v", err)
	}
	if err := media(`{"conversation":"segredo`); err == nil || strings.Contains(err.Error(), "segredo") {
		t.Errorf("what cannot be read: %v", err)
	}
}

func TestReceiptsAreGroupedBySender(t *testing.T) {
	group, err := receiptsBySender([]receipt{
		{ID: "A", Sender: "9@lid"}, {ID: "B", Sender: "8@lid"}, {ID: "C", Sender: "9@lid"},
	})
	if err != nil {
		t.Fatal(err)
	}
	ana, bia := types.NewJID("9", types.HiddenUserServer), types.NewJID("8", types.HiddenUserServer)
	if fmt.Sprint(group[ana]) != "[A C]" || fmt.Sprint(group[bia]) != "[B]" || len(group) != 2 {
		t.Errorf("grouped as %v", group)
	}
	private, err := receiptsBySender([]receipt{{ID: "A"}, {ID: "B"}})
	if err != nil || fmt.Sprint(private[types.EmptyJID]) != "[A B]" {
		t.Errorf("a private chat: %v, %v", private, err)
	}
	tooMany := make([]receipt, maxReceipts+1)
	for i := range tooMany {
		tooMany[i] = receipt{ID: fmt.Sprint(i)}
	}
	for name, messages := range map[string][]receipt{
		"none":     nil,
		"no id":    {{ID: "", Sender: "9@lid"}},
		"too many": tooMany,
	} {
		if _, err := receiptsBySender(messages); !errors.Is(err, errInvalid) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestAHistoryRequestStartsFromTheOldestStoredMessage(t *testing.T) {
	chat := types.NewJID("77", types.HiddenUserServer)
	at := time.Date(2026, 11, 1, 10, 0, 0, 0, time.UTC)
	var client *whatsmeow.Client // building the request touches no connection
	request := client.BuildHistorySyncRequest(
		historyAnchor(chat, db.Oldest{WaID: "OLD", FromMe: true, At: at}), 50)
	asked := request.GetProtocolMessage().GetPeerDataOperationRequestMessage().GetHistorySyncOnDemandRequest()
	if asked.GetChatJID() != "77@lid" || asked.GetOldestMsgID() != "OLD" || !asked.GetOldestMsgFromMe() ||
		asked.GetOldestMsgTimestampMS() != at.Unix() || asked.GetOnDemandMsgCount() != 50 {
		t.Errorf("asked %v", asked)
	}
}

func TestAHistoryRequestIsValidatedBeforeTheSession(t *testing.T) {
	server := New(nil, nil, "token", slog.New(slog.DiscardHandler))
	for _, body := range []string{
		`{"chatJid":"77@lid","count":0}`, `{"chatJid":"77@lid","count":101}`,
		`{"chatJid":"status@broadcast","count":50}`, `{"chatJid":"","count":50}`, `{`,
	} {
		request := request{
			Request: httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body)),
			w:       httptest.NewRecorder(),
		}
		if _, err := server.history(t.Context(), request); !errors.Is(err, errInvalid) {
			t.Errorf("%s: %v", body, err)
		}
	}
}
