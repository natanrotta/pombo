package outbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"go.mau.fi/whatsmeow"

	"pingo/connector/internal/db"
	"pingo/connector/internal/wa"
)

func TestClassifySend(t *testing.T) {
	server := func(code int) error { return fmt.Errorf("%w %d", whatsmeow.ErrServerReturnedError, code) }
	for _, tc := range []struct {
		name   string
		err    error
		want   Outcome
		reason string
	}{
		{"reachout timelock", server(463), Restricted, "reachout_timelock"},
		{"new contact limit", server(475), Restricted, "new_contact_limit"},
		{"server busy", server(503), Transient, "server_busy"},
		{"rate limited", server(429), Transient, "server_busy"},
		{"rejected", server(479), Permanent, "rejected_by_whatsapp"},
		{"not on WhatsApp", fmt.Errorf("x: %w", whatsmeow.ErrRecipientNotOnWhatsApp), Permanent, "not_on_whatsapp"},
		{"socket down before sending", whatsmeow.ErrNotConnected, Transient, "connection_lost"},
		{"lookup interrupted", fmt.Errorf("x: %w", whatsmeow.ErrIQDisconnected), Transient, "connection_lost"},
		{"lookup rejected", fmt.Errorf("x: %w", whatsmeow.ErrIQForbidden), Permanent, "lookup_rejected"},
		{"lookup rate limited", fmt.Errorf("x: %w", whatsmeow.ErrIQRateOverLimit), Transient, "lookup_failed"},
		// The message frame was written and nobody knows what happened to it.
		{"no ack in time", whatsmeow.ErrMessageTimedOut, Ambiguous, "no_confirmation"},
		{"dropped while sending", &whatsmeow.DisconnectedError{Action: "message send"}, Ambiguous, "no_confirmation"},
		{"deadline", context.DeadlineExceeded, Ambiguous, "no_confirmation"},
		{"anything unknown", errors.New("surprise"), Ambiguous, "no_confirmation"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := ClassifySend(tc.err); got.Outcome != tc.want || got.Reason != tc.reason {
				t.Fatalf("got %+v", got)
			}
		})
	}
}

func TestClassifyPrepareIsNeverAmbiguous(t *testing.T) {
	if got := ClassifyPrepare(fmt.Errorf("x: %w", permanent("media_too_large"))); got.Outcome != Permanent || got.Reason != "media_too_large" {
		t.Errorf("got %+v", got)
	}
	if got := ClassifyPrepare(errors.New("upload failed")); got.Outcome != Transient {
		t.Errorf("got %+v", got)
	}
}

func TestRetryDelayIsBounded(t *testing.T) {
	for attempts, want := range map[int]time.Duration{
		0: 5 * time.Second, 1: 5 * time.Second, 2: 10 * time.Second, 8: 10 * time.Minute, 1000: 10 * time.Minute,
	} {
		if got := retryDelay(attempts); got != want {
			t.Errorf("attempt %d: %s, want %s", attempts, got, want)
		}
	}
}

func TestIsPublic(t *testing.T) {
	for address, want := range map[string]bool{
		"8.8.8.8": true, "2606:4700::1111": true,
		"127.0.0.1": false, "10.0.0.1": false, "172.16.0.1": false, "192.168.1.1": false,
		"169.254.169.254": false, "100.64.0.1": false, "0.0.0.0": false, "224.0.0.1": false,
		"255.255.255.255": false, "198.18.0.1": false, "::1": false, "::": false,
		"fe80::1": false, "fe80::1%en0": false, "fc00::1": false, "fec0::1": false, "ff02::1": false,
		// IPv4 hidden in IPv6.
		"::ffff:127.0.0.1": false, "::ffff:a00:1": false, "::10.0.0.1": false,
		"64:ff9b::a00:1": false, "64:ff9b:1::a00:1": false, "2002:a00:1::": false, "2001::1": false,
	} {
		if got := isPublic(netip.MustParseAddr(address)); got != want {
			t.Errorf("%s: %v, want %v", address, got, want)
		}
	}
}

func reason(err error) string {
	if fixed, ok := errors.AsType[permanentError](err); ok {
		return fixed.reason
	}
	return ""
}

func TestFetchBlocksPrivateAddresses(t *testing.T) {
	hits := 0
	private := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hits++ }))
	defer private.Close()

	_, err := NewFetcher().Load(t.Context(), private.URL)
	if reason(err) != "media_url_blocked" || hits != 0 {
		t.Fatalf("direct: %v (%d hits)", err, hits)
	}
	if _, err := NewFetcher().Load(t.Context(), strings.Replace(private.URL, "127.0.0.1", "localhost", 1)); reason(err) != "media_url_blocked" || hits != 0 {
		t.Fatalf("by name: %v (%d hits)", err, hits)
	}
}

func TestFetchChecksEveryRedirect(t *testing.T) {
	hits := 0
	private := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hits++ }))
	defer private.Close()
	front := httptest.NewServer(http.RedirectHandler(private.URL, http.StatusFound))
	defer front.Close()

	// Lets the first connection through and refuses the one the redirect opens.
	connections := 0
	fetcher := newFetcher(func(netip.Addr) bool { connections++; return connections == 1 }, 1<<20)
	if _, err := fetcher.Load(t.Context(), front.URL); reason(err) != "media_url_blocked" || hits != 0 {
		t.Fatalf("followed a redirect to a blocked address: %v (%d hits)", err, hits)
	}
}

func TestFetchLimitsAndStatuses(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ok":
			w.Header().Set("Content-Type", "image/png")
			_, _ = io.WriteString(w, "12345")
		case "/declared-big":
			w.Header().Set("Content-Length", "100")
			_, _ = io.WriteString(w, strings.Repeat("x", 100))
		case "/streamed-big":
			w.(http.Flusher).Flush() // no Content-Length
			_, _ = io.WriteString(w, strings.Repeat("x", 100))
		case "/missing":
			w.WriteHeader(http.StatusNotFound)
		case "/broken":
			w.WriteHeader(http.StatusBadGateway)
		}
	}))
	defer server.Close()
	fetcher := newFetcher(func(netip.Addr) bool { return true }, 10)

	got, err := fetcher.Load(t.Context(), server.URL+"/ok")
	if err != nil || string(got.data) != "12345" || got.declared != "image/png" {
		t.Fatalf("got %+v, %v", got, err)
	}
	for path, want := range map[string]string{
		"/declared-big": "media_too_large", "/streamed-big": "media_too_large",
		"/missing": "media_unavailable", "/empty": "media_unavailable",
	} {
		if _, err := fetcher.Load(t.Context(), server.URL+path); reason(err) != want {
			t.Errorf("%s: %v", path, err)
		}
	}
	if _, err := fetcher.Load(t.Context(), server.URL+"/broken"); err == nil || reason(err) != "" {
		t.Errorf("a 502 must be retried: %v", err)
	}
}

func TestLoadBase64(t *testing.T) {
	fetcher := newFetcher(isPublic, 10)
	if got, err := fetcher.Load(t.Context(), "aGVsbG8="); err != nil || string(got.data) != "hello" {
		t.Errorf("plain: %+v, %v", got, err)
	}
	if got, err := fetcher.Load(t.Context(), "data:audio/ogg;base64,aGVsbG8="); err != nil || got.declared != "audio/ogg" {
		t.Errorf("data URL: %+v, %v", got, err)
	}
	for source, want := range map[string]string{
		"": "invalid_media", "data:image/png": "invalid_media", "file:///etc/passwd": "invalid_media",
		"MTIzNDU2Nzg5MDEyMzQ1": "media_too_large",
	} {
		if _, err := fetcher.Load(t.Context(), source); reason(err) != want {
			t.Errorf("%q: %v", source, err)
		}
	}
}

func TestMediaMime(t *testing.T) {
	png := []byte("\x89PNG\r\n\x1a\n")
	for _, tc := range []struct {
		name, kind, declared, fileName string
		data                           []byte
		want                           string
		ok                             bool
	}{
		{"image", "image", "", "", png, "image/png", true},
		{"a page pretending to be an image", "image", "image/png", "", []byte("<html>"), "text/html", false},
		{"voice note", "audio", "", "", []byte("OggS\x00"), "audio/ogg; codecs=opus", true},
		{"raw audio trusts the declared type", "audio", "audio/mpeg", "", []byte{0xff, 0xfb, 0x90, 0}, "audio/mpeg", true},
		{"audio that is an image", "audio", "audio/mpeg", "", png, "audio/mpeg", false},
		{"document by its name", "document", "application/octet-stream", "a.pdf", []byte("x"), "application/pdf", true},
		{"document by the header", "document", "application/zip", "", []byte("x"), "application/zip", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := mediaMime(tc.kind, file{data: tc.data, declared: tc.declared}, tc.fileName)
			if got != tc.want || ok != tc.ok {
				t.Fatalf("got %q, %v", got, ok)
			}
		})
	}
}

func TestPaceKeepsTheGapAndTheCeiling(t *testing.T) {
	w := &Worker{pace: Pace{GapMin: 2 * time.Second, GapMax: 6 * time.Second, PerMinute: 5}}
	now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	var sent []time.Time
	for range 100 {
		sent = append(sent, now)
		w.paced(now)
		gap := w.delay(now)
		if gap < w.pace.GapMin {
			t.Fatalf("gap of %s", gap)
		}
		now = now.Add(gap)
	}
	for i := w.pace.PerMinute; i < len(sent); i++ {
		if span := sent[i].Sub(sent[i-w.pace.PerMinute]); span < time.Minute {
			t.Fatalf("%d sends in %s", w.pace.PerMinute+1, span)
		}
	}
}

type call struct{ method, status, reason string }

type fakeStore struct {
	Store
	failures int
	calls    []call
}

func (f *fakeStore) record(c call) error {
	if f.failures > 0 {
		f.failures--
		return errors.New("database down")
	}
	f.calls = append(f.calls, c)
	return nil
}

func (f *fakeStore) Reschedule(_ context.Context, _ string, _ time.Time) error {
	return f.record(call{"reschedule", "", ""})
}

func (f *fakeStore) EndSend(_ context.Context, _, _, status, reason string) error {
	return f.record(call{"end", status, reason})
}

func (f *fakeStore) PauseOutreach(_ context.Context, _ string, _ time.Time, reason string, _ int) error {
	return f.record(call{"pause", "", reason})
}

func TestSettle(t *testing.T) {
	for _, tc := range []struct {
		name     string
		outcome  Outcome
		attempts int
		want     []call
	}{
		{"transient is rescheduled", Transient, 1, []call{{"reschedule", "", ""}}},
		{"transient gives up in the end", Transient, maxAttempts, []call{{"end", db.OutboxFailed, "r"}}},
		{"permanent fails", Permanent, 1, []call{{"end", db.OutboxFailed, "r"}}},
		{"ambiguous is never retried", Ambiguous, 1, []call{{"end", db.OutboxUncertain, "r"}}},
		{"a restriction pauses before it fails", Restricted, 1, []call{{"pause", "", "r"}, {"end", db.OutboxFailed, "r"}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := &fakeStore{failures: 1} // the outcome survives a database hiccup
			w := &Worker{store: store, log: slog.New(slog.DiscardHandler)}
			w.settle(t.Context(), &db.OutboxItem{ID: "o", Attempts: tc.attempts}, Failure{Outcome: tc.outcome, Reason: "r"})
			if fmt.Sprint(store.calls) != fmt.Sprint(tc.want) {
				t.Fatalf("got %v, want %v", store.calls, tc.want)
			}
		})
	}
}

func TestFillAddsTheContentAndWhatIsReadWithoutIt(t *testing.T) {
	for _, tc := range []struct {
		name    string
		content wa.Content
		want    db.Message
	}{
		{"text", wa.Content{Text: "oi"}, db.Message{}},
		{"media that answers", wa.Content{
			QuotedWaMessageID: "Q", Media: &wa.Media{MimeType: "image/png", SizeBytes: 10},
		}, db.Message{HasMedia: true, MediaMime: "image/png", MediaSize: 10, ReplyToWaID: "Q"}},
	} {
		got, err := Fill(db.Message{}, tc.content, []byte("\n\x02oi"))
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		var content wa.Content
		if err := json.Unmarshal([]byte(got.Content), &content); err != nil || !reflect.DeepEqual(content, tc.content) {
			t.Errorf("%s: %s, %v", tc.name, got.Content, err)
		}
		if raw, err := wa.DecodeRaw(got.Raw); err != nil || raw.GetConversation() != "oi" {
			t.Errorf("%s: %s, %v", tc.name, got.Raw, err)
		}
		got.Content, got.Raw = "", ""
		if *got != tc.want {
			t.Errorf("%s: got %+v", tc.name, *got)
		}
	}
}

func TestPersistGivesUpOnlyDuringAShutdown(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	tries := 0
	w := &Worker{log: slog.New(slog.DiscardHandler)}
	w.persist(ctx, func(ctx context.Context) error {
		if ctx.Err() != nil {
			t.Error("the write inherited the cancelled context")
		}
		tries++
		return errors.New("database down")
	})
	if tries != 3 {
		t.Errorf("%d tries", tries)
	}
}

func TestPersistDoesNotInsistOnRefusedData(t *testing.T) {
	tries := 0
	w := &Worker{log: slog.New(slog.DiscardHandler)}
	saved := w.persist(t.Context(), func(context.Context) error {
		tries++
		return &pgconn.PgError{Code: "22021"}
	})
	if saved || tries != 1 {
		t.Errorf("saved=%v after %d tries", saved, tries)
	}
}

type offline struct{}

func (offline) Client() *whatsmeow.Client { return nil }

func TestAnOfflineDeviceClaimsNothing(t *testing.T) {
	w := NewWorker("d", offline{}, nil, nil, Pace{}, slog.New(slog.DiscardHandler))
	if err := w.step(t.Context()); err != nil { // a nil store would panic
		t.Fatal(err)
	}
}

type storedMessage struct {
	Store
	raw string
}

func (s storedMessage) FindMessage(context.Context, string, string) (db.StoredMessage, error) {
	return db.StoredMessage{WaID: "WA1", SenderJID: "99@lid", Raw: s.raw}, nil
}

func TestQuoteReadsBothFormsOfTheRawMessage(t *testing.T) {
	for raw, ok := range map[string]bool{
		`{"conversation":"oi"}`: true, "pb:CgJvaQ==": true, "v1.AAAA": false,
	} {
		w := &Worker{store: storedMessage{raw: raw}}
		quote, err := w.quote(t.Context(), "id")
		if !ok {
			if got := ClassifyPrepare(err); got.Outcome != Permanent || got.Reason != "message_not_found" {
				t.Errorf("%s: %+v", raw, got)
			}
			continue
		}
		if err != nil || quote.GetQuotedMessage().GetConversation() != "oi" || quote.GetStanzaID() != "WA1" {
			t.Errorf("%s: %v, %v", raw, quote, err)
		}
	}
}

func TestReactionOfKeepsOneReactorPerPerson(t *testing.T) {
	at := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	private := db.Chat{JID: "1@lid", Phone: "551"}
	group := db.Chat{JID: "g@g.us", IsGroup: true}
	reaction := wa.Reaction{Emoji: "👍", TargetWaMessageID: "T"}
	for _, tc := range []struct {
		name   string
		chat   db.Chat
		fromMe bool
		sender string
		member string
		want   db.Reaction
	}{
		{"ours, whatever device sent it", private, true, "me@s.whatsapp.net", "", db.Reaction{
			Chat: private, Reactor: db.OwnReactor, FromMe: true,
		}},
		{"theirs in a private chat, by phone or LID", private, false, "551@s.whatsapp.net", "", db.Reaction{
			Chat: private, Reactor: "1@lid", SenderJID: "551@s.whatsapp.net", SenderName: "Ana",
		}},
		{"theirs in a group, by who sent it", group, false, "2@lid", "", db.Reaction{
			Chat: group, Reactor: "2@lid", SenderJID: "2@lid", SenderName: "Ana",
		}},
		{"theirs in a group by phone, as the member's LID", group, false, "552@s.whatsapp.net", "2@lid", db.Reaction{
			Chat: group, Reactor: "2@lid", SenderJID: "552@s.whatsapp.net", SenderName: "Ana",
		}},
	} {
		got := ReactionOf(tc.chat, "R1", reaction, tc.fromMe, tc.sender, tc.member, "Ana", at)
		tc.want.WaID, tc.want.TargetWaID, tc.want.Emoji, tc.want.At = "R1", "T", "👍", at
		if got != tc.want {
			t.Errorf("%s: got %+v, want %+v", tc.name, got, tc.want)
		}
	}
}
