package wa

import (
	"context"
	"errors"
	"testing"

	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/types"
)

func TestExtract(t *testing.T) {
	context := &waE2E.ContextInfo{StanzaID: new("QUOTED")}
	cases := []struct {
		name     string
		message  *waE2E.Message
		wantType string
		check    func(Content) bool
	}{
		{"text", &waE2E.Message{Conversation: new("oi")}, TypeText,
			func(c Content) bool { return c.Text == "oi" }},
		{"empty text is still a message", &waE2E.Message{Conversation: new("")}, TypeText,
			func(c Content) bool { return c.Text == "" }},
		{"reply", &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: new("sim"), ContextInfo: context}}, TypeText,
			func(c Content) bool { return c.Text == "sim" && c.QuotedWaMessageID == "QUOTED" }},
		{"image with caption", &waE2E.Message{ImageMessage: &waE2E.ImageMessage{Caption: new("foto"), Mimetype: new("image/png"), FileLength: new(uint64(10))}}, TypeImage,
			func(c Content) bool {
				return c.Text == "foto" && c.Media.MimeType == "image/png" && c.Media.SizeBytes == 10
			}},
		{"document without a file name", &waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{Title: new("contrato")}}, TypeDocument,
			func(c Content) bool { return c.Media.FileName == "contrato" }},
		{"reaction", &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{Text: new("👍"), Key: &waCommon.MessageKey{ID: new("T")}}}, TypeReaction,
			func(c Content) bool { return c.Reaction.Emoji == "👍" && c.Reaction.TargetWaMessageID == "T" }},
		{"anything else is shown as unsupported", &waE2E.Message{PollCreationMessage: &waE2E.PollCreationMessage{}}, TypeUnsupported,
			func(Content) bool { return true }},
		{"text that also carries a sender key", &waE2E.Message{
			Conversation: new("grupo"), SenderKeyDistributionMessage: &waE2E.SenderKeyDistributionMessage{},
		}, TypeText, func(c Content) bool { return c.Text == "grupo" }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			gotType, content, ok := Extract(tc.message)
			if !ok || gotType != tc.wantType || !tc.check(content) {
				t.Fatalf("got %s %+v (%v)", gotType, content, ok)
			}
		})
	}
}

func TestIsForwarded(t *testing.T) {
	forwarded := &waE2E.ContextInfo{IsForwarded: new(true)}
	for name, tc := range map[string]struct {
		message *waE2E.Message
		want    bool
	}{
		"nil":        {nil, false},
		"plain text": {&waE2E.Message{Conversation: new("oi")}, false},
		"reply": {&waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{
			ContextInfo: &waE2E.ContextInfo{StanzaID: new("Q")},
		}}, false},
		"text": {&waE2E.Message{
			MessageContextInfo:  &waE2E.MessageContextInfo{},
			ExtendedTextMessage: &waE2E.ExtendedTextMessage{ContextInfo: forwarded},
		}, true},
		"image": {&waE2E.Message{ImageMessage: &waE2E.ImageMessage{ContextInfo: forwarded}}, true},
	} {
		if got := IsForwarded(tc.message); got != tc.want {
			t.Errorf("%s: %v", name, got)
		}
	}
}

func TestExtractSkipsProtocolTraffic(t *testing.T) {
	for name, message := range map[string]*waE2E.Message{
		"nil":          nil,
		"empty":        {},
		"revoke":       {ProtocolMessage: &waE2E.ProtocolMessage{}},
		"poll vote":    {PollUpdateMessage: &waE2E.PollUpdateMessage{}},
		"sender key":   {SenderKeyDistributionMessage: &waE2E.SenderKeyDistributionMessage{}},
		"keys + info":  {SenderKeyDistributionMessage: &waE2E.SenderKeyDistributionMessage{}, MessageContextInfo: &waE2E.MessageContextInfo{}},
		"context only": {MessageContextInfo: &waE2E.MessageContextInfo{}},
	} {
		if kind, _, ok := Extract(message); ok {
			t.Errorf("%s became a %s message", name, kind)
		}
	}
}

type fakeLIDs struct {
	store.LIDStore
	lid, phone types.JID
	err        error
}

func (f fakeLIDs) GetLIDForPN(context.Context, types.JID) (types.JID, error) { return f.lid, f.err }
func (f fakeLIDs) GetPNForLID(context.Context, types.JID) (types.JID, error) { return f.phone, f.err }

func TestCanonicalChatPrefersTheLID(t *testing.T) {
	phone := types.JID{User: "5511", Device: 3, Server: types.DefaultUserServer}
	lid := types.NewJID("99", types.HiddenUserServer)
	group := types.NewJID("123-456", types.GroupServer)
	none := types.EmptyJID

	for _, tc := range []struct {
		name               string
		jid, alt           types.JID
		lids               fakeLIDs
		wantJID, wantPhone string
	}{
		{"phone with its LID attached", phone, lid, fakeLIDs{}, "99@lid", "5511"},
		{"LID with its phone attached", lid, phone, fakeLIDs{}, "99@lid", "5511"},
		{"phone, LID known from before", phone, none, fakeLIDs{lid: lid}, "99@lid", "5511"},
		{"phone, LID unknown", phone, none, fakeLIDs{}, "5511@s.whatsapp.net", "5511"},
		{"LID, phone unknown", lid, none, fakeLIDs{}, "99@lid", ""},
		{"group", group, none, fakeLIDs{err: errors.New("must not be called")}, "123-456@g.us", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			chat, err := CanonicalChat(t.Context(), tc.lids, tc.jid, tc.alt)
			if err != nil || chat.JID != tc.wantJID || chat.Phone != tc.wantPhone {
				t.Fatalf("got %+v, %v", chat, err)
			}
		})
	}

	// A lookup error must not create a second chat for the same person.
	if _, err := CanonicalChat(t.Context(), fakeLIDs{err: errors.New("db down")}, phone, none); err == nil {
		t.Error("the lookup error was swallowed")
	}
}

func TestIsConversation(t *testing.T) {
	for server, want := range map[string]bool{
		types.DefaultUserServer: true, types.HiddenUserServer: true, types.GroupServer: true,
		types.BroadcastServer: false, types.NewsletterServer: false, types.BotServer: false,
	} {
		if got := IsConversation(types.NewJID("1", server)); got != want {
			t.Errorf("%s: %v", server, got)
		}
	}
}
