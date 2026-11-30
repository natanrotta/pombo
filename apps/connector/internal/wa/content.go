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
	// Text is the message, or the caption of a media message.
	Text     string    `json:"text,omitempty"`
	Media    *Media    `json:"media,omitempty"`
	Reaction *Reaction `json:"reaction,omitempty"`
	Location *Location `json:"location,omitempty"`
	Contact  *Contact  `json:"contact,omitempty"`
	// QuotedWaMessageID is WhatsApp's id of the message this one answers.
	QuotedWaMessageID string `json:"quotedWaMessageId,omitempty"`
}

type Media struct {
	MimeType  string `json:"mimeType,omitempty"`
	FileName  string `json:"fileName,omitempty"`
	SizeBytes uint64 `json:"sizeBytes,omitempty"`
	Seconds   uint32 `json:"seconds,omitempty"`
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
}

type Contact struct {
	Name  string `json:"name,omitempty"`
	VCard string `json:"vcard,omitempty"`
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
