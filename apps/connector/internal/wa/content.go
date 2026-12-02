// Package wa translates between WhatsApp's protobufs and Pingo's own shapes.
package wa

import (
	"cmp"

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
	// Contacts holds every shared card. Contact is of old data: one card.
	Contacts    []Contact    `json:"contacts,omitempty"`
	Contact     *Contact     `json:"contact,omitempty"`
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
	// Live is a location that moves: only its first point is kept.
	Live bool `json:"live,omitempty"`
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
// (key exchange, edits, revokes, poll votes), which is not a message.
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
			Media: &Media{MimeType: image.GetMimetype(), SizeBytes: image.GetFileLength()},
		}, true

	case m.VideoMessage != nil:
		video := m.GetVideoMessage()
		return TypeVideo, Content{
			Text: video.GetCaption(), QuotedWaMessageID: quoted(video),
			Media: &Media{
				MimeType: video.GetMimetype(), SizeBytes: video.GetFileLength(),
				Seconds: video.GetSeconds(),
			},
		}, true

	case m.AudioMessage != nil:
		audio := m.GetAudioMessage()
		return TypeAudio, Content{
			QuotedWaMessageID: quoted(audio),
			Media: &Media{
				MimeType: audio.GetMimetype(), SizeBytes: audio.GetFileLength(),
				Seconds: audio.GetSeconds(),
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
			Media:             &Media{MimeType: sticker.GetMimetype(), SizeBytes: sticker.GetFileLength()},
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
				Name: cmp.Or(location.GetName(), location.GetAddress()),
			},
		}, true

	case m.ContactMessage != nil:
		contact := m.GetContactMessage()
		return TypeContact, Content{
			QuotedWaMessageID: quoted(contact),
			Contact:           &Contact{Name: contact.GetDisplayName(), VCard: contact.GetVcard()},
		}, true

	case m.ProtocolMessage != nil, m.PollUpdateMessage != nil, m.EncReactionMessage != nil,
		m.EncCommentMessage != nil, m.SecretEncryptedMessage != nil,
		m.KeepInChatMessage != nil, m.PinInChatMessage != nil:
		return "", Content{}, false

	case onlyMetadata(m):
		return "", Content{}, false
	}
	// Someone did send something: say so, instead of hiding it.
	return TypeUnsupported, Content{}, true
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
