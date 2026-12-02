package outbox

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"

	"pingo/connector/internal/db"
	"pingo/connector/internal/wa"
)

// webp builds a RIFF file of the given chunks (fourCC, then body).
func webp(chunks ...string) []byte {
	var body []byte
	for i := 0; i < len(chunks); i += 2 {
		body = append(body, chunks[i]...)
		body = binary.LittleEndian.AppendUint32(body, uint32(len(chunks[i+1])))
		body = append(body, chunks[i+1]...)
		if len(chunks[i+1])%2 == 1 {
			body = append(body, 0)
		}
	}
	data := append([]byte("RIFF"), binary.LittleEndian.AppendUint32(nil, uint32(4+len(body)))...)
	return append(append(data, "WEBP"...), body...)
}

var mp4 = []byte("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom")

func TestAnimatedWebP(t *testing.T) {
	flags := func(f byte) string { return string([]byte{f, 0, 0, 0, 0, 0, 0, 0, 0, 0}) }
	for _, tc := range []struct {
		name string
		data []byte
		want bool
	}{
		{"a still image", webp("VP8 ", "frame"), false},
		{"a still image with the extended header", webp("VP8X", flags(0x10), "VP8 ", "frame"), false},
		{"the animation flag", webp("VP8X", flags(0x02), "ANIM", "loop", "ANMF", "frame"), true},
		{"the flag alone", webp("VP8X", flags(0x02)), true},
		{"the chunk without the flag", webp("VP8X", flags(0), "ICCP", "odd", "ANIM", "loop"), true},
		{"a chunk longer than the file", append(webp("VP8 ", "x")[:12], "VP8 \xff\xff\xff\x7fANIM"...), false},
		{"not a WebP", []byte("\x89PNG\r\n\x1a\n"), false},
		{"nothing", nil, false},
	} {
		if got := animatedWebP(tc.data); got != tc.want {
			t.Errorf("%s: %v", tc.name, got)
		}
	}
}

func TestStickerAndGIFMime(t *testing.T) {
	still := webp("VP8 ", "frame")
	for _, tc := range []struct {
		name, kind string
		data       []byte
		ok         bool
	}{
		{"a WebP sticker", "sticker", still, true},
		{"a PNG is not a sticker", "sticker", []byte("\x89PNG\r\n\x1a\n"), false},
		{"a sticker too large for WhatsApp", "sticker", webp("VP8 ", strings.Repeat("x", maxStickerBytes)), false},
		{"an MP4 GIF", "gif", mp4, true},
		{"a real .gif must be converted", "gif", []byte("GIF89a"), false},
		{"a WebP is not a GIF", "gif", still, false},
	} {
		got, ok := mediaMime(tc.kind, file{data: tc.data, declared: "image/png"}, "a.png")
		if ok != tc.ok || ok && got != map[string]string{"sticker": "image/webp", "gif": "video/mp4"}[tc.kind] {
			t.Errorf("%s: %q, %v", tc.name, got, ok)
		}
	}
}

var someQuote = &waE2E.ContextInfo{StanzaID: new("Q"), Participant: new("1@lid")}

// stored is what record keeps of a message we built (Extract, then Fill).
func stored(t *testing.T, message *waE2E.Message) (string, wa.Content) {
	t.Helper()
	kind, content, ok := wa.Extract(message)
	if !ok {
		t.Fatal("not a message")
	}
	m, err := Fill(db.Message{Type: kind}, content, []byte{})
	if err != nil {
		t.Fatal(err)
	}
	var back wa.Content
	if err := json.Unmarshal([]byte(m.Content), &back); err != nil {
		t.Fatal(err)
	}
	if back.QuotedWaMessageID != "Q" || m.ReplyToWaID != "Q" {
		t.Errorf("%s lost its quote", kind)
	}
	return kind, back
}

func TestAStickerAndAGIFAreStoredAsSuch(t *testing.T) {
	up := whatsmeow.UploadResponse{URL: "u", DirectPath: "/d", FileLength: 9}
	out := Outgoing{Text: "legenda"}
	animated := webp("VP8X", "\x02\x00\x00\x00\x00\x00\x00\x00\x00\x00", "ANIM", "loop")

	sticker := mediaMessage("sticker", out, "image/webp", animated, up, someQuote)
	if s := sticker.GetStickerMessage(); s == nil || s.GetMimetype() != "image/webp" || !s.GetIsAnimated() {
		t.Fatalf("sticker: %v", sticker)
	}
	kind, content := stored(t, sticker)
	if kind != wa.TypeSticker || !content.Media.Animated || content.Text != "" {
		t.Errorf("sticker stored as %s %+v", kind, content)
	}
	if still := mediaMessage("sticker", out, "image/webp", webp("VP8 ", "x"), up, nil); still.GetStickerMessage().GetIsAnimated() {
		t.Error("a still sticker moves")
	}

	gif := mediaMessage("gif", out, "video/mp4", mp4, up, someQuote)
	if v := gif.GetVideoMessage(); v == nil || !v.GetGifPlayback() || v.GetMimetype() != "video/mp4" {
		t.Fatalf("gif: %v", gif)
	}
	kind, content = stored(t, gif)
	if kind != wa.TypeVideo || !content.Media.GIF || content.Text != "legenda" {
		t.Errorf("gif stored as %s %+v", kind, content)
	}
}

// found is a store that has one message, or none.
type found struct {
	Store
	message db.StoredMessage
	err     error
}

func (f found) FindMessage(context.Context, string, string) (db.StoredMessage, error) {
	return f.message, f.err
}

// quoting has a message to quote.
var quoting = found{message: db.StoredMessage{
	ChatJID: "1@lid", WaID: "Q", SenderJID: "1@lid", Raw: `{"conversation":"oi"}`,
}}

func TestALocationIsAPinThatExists(t *testing.T) {
	w := &Worker{store: quoting}
	to := types.NewJID("1", types.HiddenUserServer)
	coordinate := func(v float64) *float64 { return &v }

	message, err := w.build(t.Context(), nil, to, "location", Outgoing{QuotedMessageID: "q", Location: &OutgoingLocation{
		Latitude: coordinate(-23.55), Longitude: coordinate(-46.63), Name: "Sé", Address: "Praça da Sé",
	}})
	if err != nil {
		t.Fatal(err)
	}
	kind, content := stored(t, message)
	if kind != wa.TypeLocation || content.Location == nil || *content.Location != (wa.Location{
		Latitude: -23.55, Longitude: -46.63, Name: "Sé", Address: "Praça da Sé",
	}) {
		t.Errorf("stored as %s %+v", kind, content.Location)
	}

	for name, place := range map[string]*OutgoingLocation{
		"no location":        nil,
		"no latitude":        {Longitude: coordinate(0)},
		"no longitude":       {Latitude: coordinate(0)},
		"latitude too far":   {Latitude: coordinate(90.1), Longitude: coordinate(0)},
		"longitude too far":  {Latitude: coordinate(0), Longitude: coordinate(-180.1)},
		"latitude too south": {Latitude: coordinate(-91), Longitude: coordinate(0)},
	} {
		_, err := w.build(t.Context(), nil, to, "location", Outgoing{Location: place})
		if got := ClassifyPrepare(err); got.Outcome != Permanent || got.Reason != "invalid_content" {
			t.Errorf("%s: %+v", name, got)
		}
	}
	// The edges of the map are places.
	if _, err := locationMessage(&OutgoingLocation{Latitude: coordinate(-90), Longitude: coordinate(180)}, nil); err != nil {
		t.Errorf("the pole: %v", err)
	}
}

func TestContactsAreCardsThatComeBackAsSent(t *testing.T) {
	w := &Worker{store: quoting}
	to := types.NewJID("1", types.HiddenUserServer)

	ana := OutgoingContact{Name: "Ana, a; da \\ loja\nnova", Phones: []string{"5511999990000", "5511888880000"}}
	message, err := w.build(t.Context(), nil, to, "contacts", Outgoing{QuotedMessageID: "q", Contacts: []OutgoingContact{ana}})
	if err != nil {
		t.Fatal(err)
	}
	card := message.GetContactMessage()
	want := "BEGIN:VCARD\nVERSION:3.0\nN:;Ana\\, a\\; da \\\\ loja\\nnova;;;\nFN:Ana\\, a\\; da \\\\ loja\\nnova\n" +
		"TEL;type=CELL;waid=5511999990000:+5511999990000\n" +
		"TEL;type=CELL;waid=5511888880000:+5511888880000\nEND:VCARD"
	if card.GetDisplayName() != ana.Name || card.GetVcard() != want {
		t.Fatalf("card %q %q", card.GetDisplayName(), card.GetVcard())
	}
	kind, content := stored(t, message)
	if kind != wa.TypeContact || len(content.Contacts) != 1 || content.Contacts[0].Name != ana.Name ||
		!slices.Equal(content.Contacts[0].Phones, ana.Phones) || content.Contacts[0].VCard != want {
		t.Errorf("stored as %s %+v", kind, content.Contacts)
	}

	three := []OutgoingContact{ana, {Name: "Bia", Phones: []string{"5521977770000"}}, {Name: "Sem número"}}
	message, err = w.build(t.Context(), nil, to, "contacts", Outgoing{QuotedMessageID: "q", Contacts: three})
	if err != nil {
		t.Fatal(err)
	}
	if got := message.GetContactsArrayMessage().GetDisplayName(); got != ana.Name+" +2" {
		t.Errorf("array named %q", got)
	}
	kind, content = stored(t, message)
	if kind != wa.TypeContact || len(content.Contacts) != 3 {
		t.Fatalf("stored as %s %+v", kind, content.Contacts)
	}
	for i, contact := range content.Contacts {
		if contact.Name != three[i].Name || !slices.Equal(contact.Phones, three[i].Phones) {
			t.Errorf("contact %d came back as %+v", i, contact)
		}
	}

	eleven := slices.Repeat([]OutgoingContact{{Name: "Ana"}}, maxContacts+1)
	for name, contacts := range map[string][]OutgoingContact{
		"none":                         nil,
		"more than ten":                eleven,
		"no name":                      {{Name: " ", Phones: []string{"55"}}},
		"a phone with a space":         {{Name: "Ana", Phones: []string{"55 11"}}},
		"a phone that breaks the card": {{Name: "Ana", Phones: []string{"55\nEND:VCARD"}}},
		"an empty phone":               {{Name: "Ana", Phones: []string{""}}},
	} {
		_, err := w.build(t.Context(), nil, to, "contacts", Outgoing{Contacts: contacts})
		if got := ClassifyPrepare(err); got.Outcome != Permanent || got.Reason != "invalid_content" {
			t.Errorf("%s: %+v", name, got)
		}
	}
	if _, err := contactsMessage(eleven[:maxContacts], nil); err != nil {
		t.Errorf("ten contacts: %v", err)
	}
}

func TestARevokeDeletesOnlyOursInItsChat(t *testing.T) {
	to := types.NewJID("1", types.HiddenUserServer)
	ours := db.StoredMessage{ChatJID: "1@lid", WaID: "WA1", SenderJID: "me@s.whatsapp.net", Outbound: true}

	w := &Worker{store: found{message: ours}}
	message, err := w.build(t.Context(), nil, to, "revoke", Outgoing{TargetMessageID: "m"})
	if err != nil {
		t.Fatal(err)
	}
	protocol := message.GetProtocolMessage()
	if protocol.GetType() != waE2E.ProtocolMessage_REVOKE || protocol.GetKey().GetID() != "WA1" ||
		!protocol.GetKey().GetFromMe() || protocol.GetKey().GetRemoteJID() != "1@lid" {
		t.Fatalf("revoke %v", protocol)
	}
	at := time.Date(2026, 12, 2, 12, 0, 0, 0, time.UTC)
	if got := revoked(to, message, at); !reflect.DeepEqual(got, db.MessageChange{
		ChatJID: "1@lid", WaID: "WA1", Outbound: true, Kind: db.ChangeDeleted, At: at,
	}) {
		t.Errorf("change %+v", got)
	}
	if got := revoked(to, message, time.Time{}); got.At.IsZero() {
		t.Error("a revoke without WhatsApp's time has no time")
	}

	theirs, deleted, elsewhere := ours, ours, ours
	theirs.Outbound = false
	deleted.Deleted = true
	elsewhere.ChatJID = "2@lid"
	for name, store := range map[string]found{
		"theirs":                {message: theirs},
		"already deleted":       {message: deleted},
		"in another chat":       {message: elsewhere},
		"not stored (any more)": {err: db.ErrNotFound},
	} {
		w := &Worker{store: store}
		_, err := w.build(t.Context(), nil, to, "revoke", Outgoing{TargetMessageID: "m"})
		if got := ClassifyPrepare(err); got.Outcome != Permanent || got.Reason != "message_not_found" {
			t.Errorf("%s: %+v", name, got)
		}
	}
}

func TestOnlyAMessageWithItsOriginalCanBeQuotedOrReactedTo(t *testing.T) {
	gone := found{message: db.StoredMessage{ChatJID: "1@lid", WaID: "WA1", SenderJID: "1@lid", Deleted: true}}
	w := &Worker{store: gone}
	to := types.NewJID("1", types.HiddenUserServer)
	for _, kind := range []string{"reaction", "text"} {
		_, err := w.build(t.Context(), nil, to, kind, Outgoing{TargetMessageID: "m", QuotedMessageID: "m", Emoji: "👍"})
		if got := ClassifyPrepare(err); got.Outcome != Permanent || got.Reason != "message_not_found" {
			t.Errorf("%s: %+v", kind, got)
		}
	}
}
