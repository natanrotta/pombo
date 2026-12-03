// Package wa translates between WhatsApp's protobufs and Pingo's own shapes.
package wa

import (
	"cmp"
	"encoding/json"
	"strings"
	"time"
	"unicode"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/reflect/protoreflect"
)

// Content is the normalized body of a stored message. It is stored as JSON and
// read by the API (StoredContent in @pingo/shared-types).
type Content struct {
	// Text is the message, the caption of a media message, or the body of
	// buttons or a list.
	Text     string    `json:"text,omitempty"`
	Media    *Media    `json:"media,omitempty"`
	Reaction *Reaction `json:"reaction,omitempty"`
	Location *Location `json:"location,omitempty"`
	// Contacts holds every shared card.
	Contacts    []Contact    `json:"contacts,omitempty"`
	Interactive *Interactive `json:"interactive,omitempty"`
	Reply       *Reply       `json:"reply,omitempty"`
	// Unsupported names what arrived and Pingo does not show (a poll, an event).
	Unsupported *Unsupported `json:"unsupported,omitempty"`
	// QuotedWaMessageID is WhatsApp's id of the message this one answers.
	QuotedWaMessageID string `json:"quotedWaMessageId,omitempty"`
}

type Media struct {
	MimeType  string `json:"mimeType,omitempty"`
	FileName  string `json:"fileName,omitempty"`
	SizeBytes uint64 `json:"sizeBytes,omitempty"`
	Seconds   uint32 `json:"seconds,omitempty"`
	Width     uint32 `json:"width,omitempty"`
	Height    uint32 `json:"height,omitempty"`
	// Voice is an audio recorded in the app, not a file.
	Voice bool `json:"voice,omitempty"`
	// GIF is a video that plays in a loop, without sound.
	GIF bool `json:"gif,omitempty"`
	// Animated is a sticker that moves.
	Animated bool `json:"animated,omitempty"`
}

type Reaction struct {
	// Emoji is empty when the reaction was removed.
	Emoji             string `json:"emoji"`
	TargetWaMessageID string `json:"targetWaMessageId"`
}

type Location struct {
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	Name      string  `json:"name,omitempty"`
	Address   string  `json:"address,omitempty"`
}

type Contact struct {
	Name   string   `json:"name,omitempty"`
	Phones []string `json:"phones,omitempty"`
	VCard  string   `json:"vcard,omitempty"`
}

// Interactive is what a message with buttons or a list offers
// (STORED_INTERACTIVE_KINDS in @pingo/shared-types).
type Interactive struct {
	Kind    string              `json:"kind"`
	Header  string              `json:"header,omitempty"`
	Footer  string              `json:"footer,omitempty"`
	Buttons []InteractiveButton `json:"buttons,omitempty"`
	List    *InteractiveList    `json:"list,omitempty"`
}

type InteractiveButton struct {
	ID    string `json:"id,omitempty"`
	Title string `json:"title"`
	URL   string `json:"url,omitempty"`
}

type InteractiveList struct {
	Button   string        `json:"button"`
	Sections []ListSection `json:"sections"`
}

type ListSection struct {
	Title string    `json:"title,omitempty"`
	Rows  []ListRow `json:"rows"`
}

type ListRow struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
}

// Reply is the person's choice among buttons or a list
// (STORED_REPLY_KINDS in @pingo/shared-types).
type Reply struct {
	Kind  string `json:"kind"`
	ID    string `json:"id,omitempty"`
	Title string `json:"title,omitempty"`
}

type Unsupported struct {
	Kind string `json:"kind"`
}

// Message types, mirrored by STORED_MESSAGE_TYPES in @pingo/shared-types.
const (
	TypeText        = "text"
	TypeImage       = "image"
	TypeAudio       = "audio"
	TypeVideo       = "video"
	TypeDocument    = "document"
	TypeSticker     = "sticker"
	TypeReaction    = "reaction"
	TypeLocation    = "location"
	TypeContact     = "contact"
	TypeInteractive = "interactive"
	TypeUnsupported = "unsupported"
)

// Extract normalizes a message. The last value is false for protocol traffic
// (key exchange, edits, revokes, poll votes), which is not a message: edits and
// revokes are read with ChangeOf.
func Extract(m *waE2E.Message) (string, Content, bool) {
	switch {
	case m == nil:
		return "", Content{}, false

	case m.Conversation != nil:
		return TypeText, Content{Text: m.GetConversation()}, true

	case m.ExtendedTextMessage != nil:
		text := m.GetExtendedTextMessage()
		return TypeText, Content{Text: text.GetText(), QuotedWaMessageID: quoted(text)}, true

	case m.ImageMessage != nil:
		image := m.GetImageMessage()
		return TypeImage, Content{
			Text: image.GetCaption(), QuotedWaMessageID: quoted(image),
			Media: &Media{
				MimeType: image.GetMimetype(), SizeBytes: image.GetFileLength(),
				Width: image.GetWidth(), Height: image.GetHeight(),
			},
		}, true

	case m.VideoMessage != nil:
		video := m.GetVideoMessage()
		return TypeVideo, Content{
			Text: video.GetCaption(), QuotedWaMessageID: quoted(video),
			Media: &Media{
				MimeType: video.GetMimetype(), SizeBytes: video.GetFileLength(),
				Seconds: video.GetSeconds(), Width: video.GetWidth(), Height: video.GetHeight(),
				GIF: video.GetGifPlayback(),
			},
		}, true

	case m.AudioMessage != nil:
		audio := m.GetAudioMessage()
		return TypeAudio, Content{
			QuotedWaMessageID: quoted(audio),
			Media: &Media{
				MimeType: audio.GetMimetype(), SizeBytes: audio.GetFileLength(),
				Seconds: audio.GetSeconds(), Voice: audio.GetPTT(),
			},
		}, true

	case m.DocumentMessage != nil:
		document := m.GetDocumentMessage()
		return TypeDocument, Content{
			Text: document.GetCaption(), QuotedWaMessageID: quoted(document),
			Media: &Media{
				MimeType: document.GetMimetype(), SizeBytes: document.GetFileLength(),
				FileName: cmp.Or(document.GetFileName(), document.GetTitle()),
			},
		}, true

	case m.StickerMessage != nil:
		sticker := m.GetStickerMessage()
		return TypeSticker, Content{
			QuotedWaMessageID: quoted(sticker),
			Media: &Media{
				MimeType: sticker.GetMimetype(), SizeBytes: sticker.GetFileLength(),
				Width: sticker.GetWidth(), Height: sticker.GetHeight(),
				Animated: sticker.GetIsAnimated(),
			},
		}, true

	case m.ReactionMessage != nil:
		reaction := m.GetReactionMessage()
		return TypeReaction, Content{Reaction: &Reaction{
			Emoji: reaction.GetText(), TargetWaMessageID: reaction.GetKey().GetID(),
		}}, true

	case m.LocationMessage != nil:
		location := m.GetLocationMessage()
		return TypeLocation, Content{
			QuotedWaMessageID: quoted(location),
			Location: &Location{
				Latitude: location.GetDegreesLatitude(), Longitude: location.GetDegreesLongitude(),
				Name: location.GetName(), Address: location.GetAddress(),
			},
		}, true

	case m.ContactMessage != nil:
		contact := m.GetContactMessage()
		return TypeContact, Content{
			QuotedWaMessageID: quoted(contact),
			Contacts:          []Contact{card(contact)},
		}, true

	case m.ContactsArrayMessage != nil:
		array := m.GetContactsArrayMessage()
		contacts := make([]Contact, 0, len(array.GetContacts()))
		for _, contact := range array.GetContacts() {
			contacts = append(contacts, card(contact))
		}
		return TypeContact, Content{QuotedWaMessageID: quoted(array), Contacts: contacts}, true

	case m.ButtonsMessage != nil:
		return TypeInteractive, buttons(m.GetButtonsMessage()), true

	case m.ListMessage != nil:
		return TypeInteractive, list(m.GetListMessage()), true

	case m.TemplateMessage != nil:
		return TypeInteractive, template(m.GetTemplateMessage()), true

	case m.InteractiveMessage != nil && m.GetInteractiveMessage().GetNativeFlowMessage() != nil:
		return TypeInteractive, nativeFlow(m.GetInteractiveMessage()), true

	case m.ButtonsResponseMessage != nil:
		answer := m.GetButtonsResponseMessage()
		return TypeInteractive, Content{
			Text: answer.GetSelectedDisplayText(), QuotedWaMessageID: quoted(answer),
			Reply: &Reply{Kind: ReplyButton, ID: answer.GetSelectedButtonID(), Title: answer.GetSelectedDisplayText()},
		}, true

	case m.TemplateButtonReplyMessage != nil:
		answer := m.GetTemplateButtonReplyMessage()
		return TypeInteractive, Content{
			Text: answer.GetSelectedDisplayText(), QuotedWaMessageID: quoted(answer),
			Reply: &Reply{Kind: ReplyButton, ID: answer.GetSelectedID(), Title: answer.GetSelectedDisplayText()},
		}, true

	case m.ListResponseMessage != nil:
		answer := m.GetListResponseMessage()
		return TypeInteractive, Content{
			Text: answer.GetTitle(), QuotedWaMessageID: quoted(answer),
			Reply: &Reply{Kind: ReplyList, ID: answer.GetSingleSelectReply().GetSelectedRowID(), Title: answer.GetTitle()},
		}, true

	case m.InteractiveResponseMessage != nil:
		answer := m.GetInteractiveResponseMessage()
		var params struct {
			ID string `json:"id"`
		}
		// A quick reply of a native flow names its button; a form does not.
		_ = json.Unmarshal([]byte(answer.GetNativeFlowResponseMessage().GetParamsJSON()), &params)
		return TypeInteractive, Content{
			Text: answer.GetBody().GetText(), QuotedWaMessageID: quoted(answer),
			Reply: &Reply{Kind: ReplyFlow, ID: params.ID, Title: answer.GetBody().GetText()},
		}, true

	case m.ProtocolMessage != nil, m.PollUpdateMessage != nil, m.EncReactionMessage != nil,
		m.EncCommentMessage != nil, m.SecretEncryptedMessage != nil,
		m.KeepInChatMessage != nil, m.PinInChatMessage != nil:
		return "", Content{}, false

	case onlyMetadata(m):
		return "", Content{}, false
	}
	// Someone did send something: say so, with what it was, instead of hiding it.
	return TypeUnsupported, Content{Unsupported: &Unsupported{Kind: unsupportedKind(m)}}, true
}

// Reply kinds, mirrored by STORED_REPLY_KINDS in @pingo/shared-types.
const (
	ReplyButton = "button"
	ReplyList   = "list"
	ReplyFlow   = "flow"
)

// Interactive kinds, mirrored by STORED_INTERACTIVE_KINDS in @pingo/shared-types.
const (
	KindButtons = "buttons"
	KindList    = "list"
	KindCTAURL  = "cta_url"
)

func card(contact *waE2E.ContactMessage) Contact {
	return Contact{
		Name: contact.GetDisplayName(), VCard: contact.GetVcard(),
		Phones: vCardPhones(contact.GetVcard()),
	}
}

// vCardPhones reads the numbers of a card: the WhatsApp id when it has one
// (`waid=`), or else the digits of the number as written.
func vCardPhones(vcard string) []string {
	var phones []string
	for line := range strings.Lines(vcard) {
		head, value, found := strings.Cut(strings.TrimSpace(line), ":")
		if !found {
			continue
		}
		// The name may carry a group, as iOS writes it: `item1.TEL;waid=…`.
		name, _, _ := strings.Cut(head, ";")
		if dot := strings.LastIndex(name, "."); dot >= 0 {
			name = name[dot+1:]
		}
		if !strings.EqualFold(name, "TEL") {
			continue
		}
		phone := ""
		for param := range strings.SplitSeq(head, ";") {
			if id, ok := strings.CutPrefix(strings.ToLower(param), "waid="); ok {
				phone = digits(id)
			}
		}
		if phone == "" {
			phone = digits(value)
		}
		if phone != "" {
			phones = append(phones, phone)
		}
	}
	return phones
}

func digits(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, s)
}

func buttons(m *waE2E.ButtonsMessage) Content {
	offer := &Interactive{Kind: KindButtons, Header: m.GetText(), Footer: m.GetFooterText()}
	for _, button := range m.GetButtons() {
		offer.Buttons = append(offer.Buttons, InteractiveButton{
			ID: button.GetButtonID(), Title: button.GetButtonText().GetDisplayText(),
		})
	}
	return Content{Text: m.GetContentText(), QuotedWaMessageID: quoted(m), Interactive: offer}
}

func list(m *waE2E.ListMessage) Content {
	menu := &InteractiveList{Button: m.GetButtonText()}
	for _, section := range m.GetSections() {
		rows := make([]ListRow, 0, len(section.GetRows()))
		for _, row := range section.GetRows() {
			rows = append(rows, ListRow{ID: row.GetRowID(), Title: row.GetTitle(), Description: row.GetDescription()})
		}
		menu.Sections = append(menu.Sections, ListSection{Title: section.GetTitle(), Rows: rows})
	}
	return Content{
		Text: m.GetDescription(), QuotedWaMessageID: quoted(m),
		Interactive: &Interactive{Kind: KindList, Header: m.GetTitle(), Footer: m.GetFooterText(), List: menu},
	}
}

// template is a business's message with buttons: replies, links or a call.
func template(m *waE2E.TemplateMessage) Content {
	if m.GetInteractiveMessageTemplate() != nil {
		return nativeFlow(m.GetInteractiveMessageTemplate())
	}
	hydrated := m.GetHydratedTemplate()
	if hydrated == nil {
		hydrated = m.GetHydratedFourRowTemplate()
	}
	offer := &Interactive{
		Kind: KindButtons, Header: hydrated.GetHydratedTitleText(), Footer: hydrated.GetHydratedFooterText(),
	}
	for _, button := range hydrated.GetHydratedButtons() {
		switch {
		case button.GetQuickReplyButton() != nil:
			reply := button.GetQuickReplyButton()
			offer.Buttons = append(offer.Buttons, InteractiveButton{ID: reply.GetID(), Title: reply.GetDisplayText()})
		case button.GetUrlButton() != nil:
			link := button.GetUrlButton()
			offer.Kind = KindCTAURL
			offer.Buttons = append(offer.Buttons, InteractiveButton{Title: link.GetDisplayText(), URL: link.GetURL()})
		case button.GetCallButton() != nil:
			offer.Buttons = append(offer.Buttons, InteractiveButton{Title: button.GetCallButton().GetDisplayText()})
		}
	}
	return Content{Text: hydrated.GetHydratedContentText(), QuotedWaMessageID: quoted(m), Interactive: offer}
}

// nativeFlow is the newer form of buttons: each one names what it does and
// carries its own parameters, as JSON.
func nativeFlow(m *waE2E.InteractiveMessage) Content {
	offer := &Interactive{Kind: KindButtons, Header: m.GetHeader().GetTitle(), Footer: m.GetFooter().GetText()}
	for _, button := range m.GetNativeFlowMessage().GetButtons() {
		var params struct {
			DisplayText string `json:"display_text"`
			ID          string `json:"id"`
			URL         string `json:"url"`
		}
		_ = json.Unmarshal([]byte(button.GetButtonParamsJSON()), &params)
		if params.URL != "" {
			offer.Kind = KindCTAURL
		}
		offer.Buttons = append(offer.Buttons, InteractiveButton{
			ID: params.ID, Title: cmp.Or(params.DisplayText, button.GetName()), URL: params.URL,
		})
	}
	return Content{Text: m.GetBody().GetText(), QuotedWaMessageID: quoted(m), Interactive: offer}
}

// unsupportedKind names what arrived, by the field WhatsApp filled: `poll` for
// every version of a poll, `live_location`, `event`, and the field's own name
// (in snake case, without "Message") for anything else.
func unsupportedKind(m *waE2E.Message) string {
	kind := "unknown"
	message := m.ProtoReflect()
	fields := message.Descriptor().Fields()
	// By field number, so that the answer never depends on map order.
	for i := range fields.Len() {
		field := fields.Get(i)
		if !message.Has(field) {
			continue
		}
		switch name := field.JSONName(); name {
		case "messageContextInfo", "senderKeyDistributionMessage", "fastRatchetKeySenderKeyDistributionMessage":
			continue
		default:
			kind = snakeCase(strings.TrimSuffix(name, "Message"))
		}
		break
	}
	switch {
	case strings.HasPrefix(kind, "poll_creation"):
		return "poll"
	case kind == "live_location":
		return "live_location"
	}
	return kind
}

func snakeCase(name string) string {
	var out strings.Builder
	for i, r := range name {
		if unicode.IsUpper(r) {
			if i > 0 {
				out.WriteByte('_')
			}
			r = unicode.ToLower(r)
		}
		out.WriteRune(r)
	}
	return out.String()
}

// Change kinds, mirrored by the `change` of `message.updated`.
const (
	ChangeEdited  = "edited"
	ChangeDeleted = "deleted"
)

// Change is what the author did to a message already sent: edited its text, or
// deleted it for everyone.
type Change struct {
	Kind       string
	TargetWaID string
	// TargetFromMe is the key's own flag: whether the target was written by
	// whoever sends the change. False in a revoke by a group admin.
	TargetFromMe bool
	// Text is the new text of an edit.
	Text string
	// At is when it was edited, when WhatsApp says so.
	At time.Time
}

var editable = map[string]bool{TypeText: true, TypeImage: true, TypeVideo: true, TypeDocument: true}

// ChangeOf reads an edit or a revoke. False for anything else.
func ChangeOf(m *waE2E.Message) (Change, bool) {
	protocol := m.GetProtocolMessage()
	target := protocol.GetKey().GetID()
	if protocol == nil || target == "" {
		return Change{}, false
	}
	fromMe := protocol.GetKey().GetFromMe()
	switch protocol.GetType() {
	case waE2E.ProtocolMessage_REVOKE:
		return Change{Kind: ChangeDeleted, TargetWaID: target, TargetFromMe: fromMe}, true
	case waE2E.ProtocolMessage_MESSAGE_EDIT:
		kind, edited, ok := Extract(protocol.GetEditedMessage())
		// Only a text or a caption is edited: anything else would wipe the text.
		if !ok || !editable[kind] {
			return Change{}, false
		}
		change := Change{Kind: ChangeEdited, TargetWaID: target, TargetFromMe: fromMe, Text: edited.Text}
		if ms := protocol.GetTimestampMS(); ms > 0 {
			change.At = time.UnixMilli(ms).UTC()
		}
		return change, true
	}
	return Change{}, false
}

// onlyMetadata reports a message that carries nothing but keys or context.
func onlyMetadata(m *waE2E.Message) bool {
	fields := 0
	for _, present := range []bool{
		m.SenderKeyDistributionMessage != nil,
		m.FastRatchetKeySenderKeyDistributionMessage != nil,
		m.MessageContextInfo != nil,
	} {
		if present {
			fields++
		}
	}
	total := 0
	m.ProtoReflect().Range(func(protoreflect.FieldDescriptor, protoreflect.Value) bool {
		total++
		return true
	})
	return total == fields
}

type quotable interface {
	GetContextInfo() *waE2E.ContextInfo
}

func quoted(m quotable) string {
	return m.GetContextInfo().GetStanzaID()
}

// IsForwarded looks at whichever kind of message this is.
func IsForwarded(m *waE2E.Message) (forwarded bool) {
	m.ProtoReflect().Range(func(_ protoreflect.FieldDescriptor, value protoreflect.Value) bool {
		if field, ok := value.Interface().(protoreflect.Message); ok {
			if content, ok := field.Interface().(quotable); ok {
				forwarded = content.GetContextInfo().GetIsForwarded()
			}
		}
		return !forwarded
	})
	return forwarded
}
