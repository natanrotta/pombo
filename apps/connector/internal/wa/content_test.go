package wa

import (
	"context"
	"errors"
	"testing"
	"time"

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
		{"a poll is unsupported, and says so", &waE2E.Message{PollCreationMessageV3: &waE2E.PollCreationMessage{}}, TypeUnsupported,
			func(c Content) bool { return c.Unsupported.Kind == "poll" }},
		{"a live location is unsupported", &waE2E.Message{LiveLocationMessage: &waE2E.LiveLocationMessage{}}, TypeUnsupported,
			func(c Content) bool { return c.Unsupported.Kind == "live_location" }},
		{"anything else keeps its own name", &waE2E.Message{EventMessage: &waE2E.EventMessage{}}, TypeUnsupported,
			func(c Content) bool { return c.Unsupported.Kind == "event" }},
		{"a voice note", &waE2E.Message{AudioMessage: &waE2E.AudioMessage{PTT: new(true), Seconds: new(uint32(7))}}, TypeAudio,
			func(c Content) bool { return c.Media.Voice && c.Media.Seconds == 7 }},
		{"an audio file", &waE2E.Message{AudioMessage: &waE2E.AudioMessage{}}, TypeAudio,
			func(c Content) bool { return !c.Media.Voice }},
		{"a GIF is a video in a loop", &waE2E.Message{VideoMessage: &waE2E.VideoMessage{GifPlayback: new(true), Width: new(uint32(320))}}, TypeVideo,
			func(c Content) bool { return c.Media.GIF && c.Media.Width == 320 }},
		{"an animated sticker", &waE2E.Message{StickerMessage: &waE2E.StickerMessage{IsAnimated: new(true)}}, TypeSticker,
			func(c Content) bool { return c.Media.Animated }},
		{"a location keeps its name and address apart", &waE2E.Message{LocationMessage: &waE2E.LocationMessage{
			DegreesLatitude: new(-23.5), DegreesLongitude: new(-46.6), Name: new("Loja"), Address: new("Rua A, 1"),
		}}, TypeLocation, func(c Content) bool {
			return c.Location.Latitude == -23.5 && c.Location.Name == "Loja" && c.Location.Address == "Rua A, 1"
		}},
		{"one contact", &waE2E.Message{ContactMessage: &waE2E.ContactMessage{
			DisplayName: new("Ana"), Vcard: new("BEGIN:VCARD\nTEL;type=CELL;waid=5511999990000:+55 11 99999-0000\nEND:VCARD"),
		}}, TypeContact, func(c Content) bool {
			return len(c.Contacts) == 1 && c.Contacts[0].Name == "Ana" && c.Contacts[0].Phones[0] == "5511999990000"
		}},
		{"a contact written by iOS, in a group", &waE2E.Message{ContactMessage: &waE2E.ContactMessage{
			DisplayName: new("Ana"), Vcard: new("BEGIN:VCARD\nitem1.TEL;waid=5511999990000:+55 11 99999-0000\nitem1.X-ABLabel:Celular\nEND:VCARD"),
		}}, TypeContact, func(c Content) bool {
			return len(c.Contacts) == 1 && len(c.Contacts[0].Phones) == 1 && c.Contacts[0].Phones[0] == "5511999990000"
		}},
		{"several contacts", &waE2E.Message{ContactsArrayMessage: &waE2E.ContactsArrayMessage{Contacts: []*waE2E.ContactMessage{
			{DisplayName: new("Ana"), Vcard: new("TEL:+55 (11) 3333-4444")},
			{DisplayName: new("Bia")},
		}}}, TypeContact, func(c Content) bool {
			return len(c.Contacts) == 2 && c.Contacts[0].Phones[0] == "551133334444" && c.Contacts[1].Phones == nil
		}},
		{"buttons", &waE2E.Message{ButtonsMessage: &waE2E.ButtonsMessage{
			ContentText: new("Escolha"), FooterText: new("rodapé"),
			Header:  &waE2E.ButtonsMessage_Text{Text: "Título"},
			Buttons: []*waE2E.ButtonsMessage_Button{{ButtonID: new("b1"), ButtonText: &waE2E.ButtonsMessage_Button_ButtonText{DisplayText: new("Sim")}}},
		}}, TypeInteractive, func(c Content) bool {
			i := c.Interactive
			return c.Text == "Escolha" && i.Kind == "buttons" && i.Header == "Título" && i.Footer == "rodapé" &&
				i.Buttons[0] == InteractiveButton{ID: "b1", Title: "Sim"}
		}},
		{"a list", &waE2E.Message{ListMessage: &waE2E.ListMessage{
			Description: new("Cardápio"), ButtonText: new("Ver"),
			Sections: []*waE2E.ListMessage_Section{{Title: new("Pratos"), Rows: []*waE2E.ListMessage_Row{{RowID: new("r1"), Title: new("Massa")}}}},
		}}, TypeInteractive, func(c Content) bool {
			l := c.Interactive.List
			return c.Text == "Cardápio" && c.Interactive.Kind == "list" && l.Button == "Ver" &&
				l.Sections[0].Title == "Pratos" && l.Sections[0].Rows[0] == ListRow{ID: "r1", Title: "Massa"}
		}},
		{"a template with a link", &waE2E.Message{TemplateMessage: &waE2E.TemplateMessage{
			HydratedTemplate: &waE2E.TemplateMessage_HydratedFourRowTemplate{
				HydratedContentText: new("Seu pedido saiu"),
				HydratedButtons: []*waE2E.HydratedTemplateButton{{HydratedButton: &waE2E.HydratedTemplateButton_UrlButton{
					UrlButton: &waE2E.HydratedTemplateButton_HydratedURLButton{DisplayText: new("Rastrear"), URL: new("https://e.com/r")},
				}}},
			},
		}}, TypeInteractive, func(c Content) bool {
			return c.Text == "Seu pedido saiu" && c.Interactive.Kind == "cta_url" &&
				c.Interactive.Buttons[0] == InteractiveButton{Title: "Rastrear", URL: "https://e.com/r"}
		}},
		{"native flow buttons", &waE2E.Message{InteractiveMessage: &waE2E.InteractiveMessage{
			Body: &waE2E.InteractiveMessage_Body{Text: new("Oferta")},
			InteractiveMessage: &waE2E.InteractiveMessage_NativeFlowMessage_{NativeFlowMessage: &waE2E.InteractiveMessage_NativeFlowMessage{
				Buttons: []*waE2E.InteractiveMessage_NativeFlowMessage_NativeFlowButton{
					{Name: new("quick_reply"), ButtonParamsJSON: new(`{"display_text":"Quero","id":"q1"}`)},
				},
			}},
		}}, TypeInteractive, func(c Content) bool {
			return c.Text == "Oferta" && c.Interactive.Kind == "buttons" &&
				c.Interactive.Buttons[0] == InteractiveButton{ID: "q1", Title: "Quero"}
		}},
		{"a button answer", &waE2E.Message{ButtonsResponseMessage: &waE2E.ButtonsResponseMessage{
			SelectedButtonID: new("b1"), Response: &waE2E.ButtonsResponseMessage_SelectedDisplayText{SelectedDisplayText: "Sim"},
		}}, TypeInteractive, func(c Content) bool {
			return c.Text == "Sim" && *c.Reply == Reply{Kind: "button", ID: "b1", Title: "Sim"}
		}},
		{"a list answer", &waE2E.Message{ListResponseMessage: &waE2E.ListResponseMessage{
			Title: new("Massa"), SingleSelectReply: &waE2E.ListResponseMessage_SingleSelectReply{SelectedRowID: new("r1")},
		}}, TypeInteractive, func(c Content) bool { return *c.Reply == Reply{Kind: "list", ID: "r1", Title: "Massa"} }},
		{"a template button answer", &waE2E.Message{TemplateButtonReplyMessage: &waE2E.TemplateButtonReplyMessage{
			SelectedID: new("t1"), SelectedDisplayText: new("Confirmar"),
		}}, TypeInteractive, func(c Content) bool { return *c.Reply == Reply{Kind: "button", ID: "t1", Title: "Confirmar"} }},
		{"a flow answer", &waE2E.Message{InteractiveResponseMessage: &waE2E.InteractiveResponseMessage{
			Body: &waE2E.InteractiveResponseMessage_Body{Text: new("Quero")},
			InteractiveResponseMessage: &waE2E.InteractiveResponseMessage_NativeFlowResponseMessage_{
				NativeFlowResponseMessage: &waE2E.InteractiveResponseMessage_NativeFlowResponseMessage{ParamsJSON: new(`{"id":"q1"}`)},
			},
		}}, TypeInteractive, func(c Content) bool { return *c.Reply == Reply{Kind: "flow", ID: "q1", Title: "Quero"} }},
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

func TestChangeOf(t *testing.T) {
	key := &waCommon.MessageKey{ID: new("TARGET")}
	revoke := &waE2E.Message{ProtocolMessage: &waE2E.ProtocolMessage{
		Type: waE2E.ProtocolMessage_REVOKE.Enum(), Key: key,
	}}
	if got, ok := ChangeOf(revoke); !ok || got != (Change{Kind: ChangeDeleted, TargetWaID: "TARGET"}) {
		t.Fatalf("revoke: %+v %v", got, ok)
	}

	edit := &waE2E.Message{ProtocolMessage: &waE2E.ProtocolMessage{
		Type: waE2E.ProtocolMessage_MESSAGE_EDIT.Enum(), Key: key, TimestampMS: new(int64(1_700_000_000_000)),
		EditedMessage: &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: new("corrigido")}},
	}}
	fromMe := &waE2E.Message{ProtocolMessage: &waE2E.ProtocolMessage{
		Type: waE2E.ProtocolMessage_REVOKE.Enum(), Key: &waCommon.MessageKey{ID: new("TARGET"), FromMe: new(true)},
	}}
	if got, ok := ChangeOf(fromMe); !ok || !got.TargetFromMe {
		t.Fatalf("the key's own flag is lost: %+v %v", got, ok)
	}

	got, ok := ChangeOf(edit)
	if !ok || got.Kind != ChangeEdited || got.Text != "corrigido" || !got.At.Equal(time.UnixMilli(1_700_000_000_000)) {
		t.Fatalf("edit: %+v %v", got, ok)
	}

	for name, message := range map[string]*waE2E.Message{
		"text":                   {Conversation: new("oi")},
		"revoke of nothing":      {ProtocolMessage: &waE2E.ProtocolMessage{Type: waE2E.ProtocolMessage_REVOKE.Enum()}},
		"another protocol":       {ProtocolMessage: &waE2E.ProtocolMessage{Type: waE2E.ProtocolMessage_EPHEMERAL_SETTING.Enum(), Key: key}},
		"edit without a message": {ProtocolMessage: &waE2E.ProtocolMessage{Type: waE2E.ProtocolMessage_MESSAGE_EDIT.Enum(), Key: key}},
		"edit of a location": {ProtocolMessage: &waE2E.ProtocolMessage{
			Type: waE2E.ProtocolMessage_MESSAGE_EDIT.Enum(), Key: key,
			EditedMessage: &waE2E.Message{LocationMessage: &waE2E.LocationMessage{DegreesLatitude: new(1.0), DegreesLongitude: new(2.0)}},
		}},
	} {
		if got, ok := ChangeOf(message); ok {
			t.Errorf("%s became %+v", name, got)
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
