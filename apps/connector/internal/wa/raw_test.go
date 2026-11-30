package wa

import (
	"bytes"
	"strings"
	"testing"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"
)

func TestRawIsReadableAndLosesNothing(t *testing.T) {
	marshal := func(m *waE2E.Message) []byte {
		raw, err := proto.Marshal(m)
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	key := bytes.Repeat([]byte{0, 0xff}, 16)
	image := &waE2E.Message{ImageMessage: &waE2E.ImageMessage{
		Mimetype: new("image/jpeg"), DirectPath: new("/v/t62?x=1&y=2"), MediaKey: key,
		FileSHA256: key, FileEncSHA256: key, FileLength: new(uint64(1) << 60),
	}}
	unknown := func(raw []byte) []byte {
		return protowire.AppendString(protowire.AppendTag(raw, 50_000, protowire.BytesType), "new")
	}
	nested := protowire.AppendBytes(
		protowire.AppendTag(nil, 3, protowire.BytesType), unknown(nil)) // imageMessage

	for _, tc := range []struct {
		name     string
		raw      []byte
		readable string // part of the JSON; empty when only the bytes are exact
	}{
		{"text", marshal(&waE2E.Message{Conversation: new("segredo")}), `segredo`},
		{"an empty message", nil, `{}`},
		{"a null character", marshal(&waE2E.Message{Conversation: new("a\x00b")}), `a\u0000b`},
		{"an image", marshal(image), `image/jpeg`},
		{"a document", marshal(&waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{
			FileName: new("conta.pdf"), MediaKey: key, DirectPath: new("/d"),
		}}), `conta.pdf`},
		{"a quote", marshal(&waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{
			Text: new("resposta"), ContextInfo: &waE2E.ContextInfo{StanzaID: new("WA1"), QuotedMessage: image},
		}}), `resposta`},
		{"a field from the future", unknown(marshal(image)), ""},
		{"one inside another message", nested, ""},
		{"text that is not UTF-8", marshal(&waE2E.Message{Conversation: new("a\xffb")}), ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			text := EncodeRaw(tc.raw)
			if tc.readable == "" && !strings.HasPrefix(text, rawPrefix) ||
				!strings.Contains(text, tc.readable) || strings.Contains(text, "\x00") {
				t.Fatalf("encoded as %q", text)
			}
			var want waE2E.Message
			if err := proto.Unmarshal(tc.raw, &want); err != nil {
				t.Fatal(err)
			}
			got, err := DecodeRaw(text)
			if err != nil || !proto.Equal(got, &want) {
				t.Fatalf("decoded as %v, %v", got, err)
			}
		})
	}
}

func TestRawThatIsNotAMessageKeepsItsBytes(t *testing.T) {
	if got := EncodeRaw([]byte{0xff}); got != "pb:/w==" {
		t.Errorf("got %q", got)
	}
	for _, text := range []string{"", "v1.AAAA", "pb:!!", "pb:/w==", "{"} {
		if _, err := DecodeRaw(text); err == nil {
			t.Errorf("decoded %q", text)
		}
	}
}

func TestRawFromANewerVersionCanBeRead(t *testing.T) {
	got, err := DecodeRaw(`{"conversation":"oi","fieldFromTheFuture":{"a":1}}`)
	if err != nil || got.GetConversation() != "oi" {
		t.Fatalf("%v, %v", got, err)
	}
}
