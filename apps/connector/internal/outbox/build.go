package outbox

import (
	"context"
	"errors"
	"mime"
	"net/http"
	"path/filepath"
	"strings"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"

	"pingo/connector/internal/db"
	"pingo/connector/internal/wa"
)

// Outgoing is what the API put in the row to send (`message.outgoing`: the
// kind and the OutgoingContent of the API's messaging module). Message
// references are Pingo ids.
type Outgoing struct {
	// Type is the kind of send: text, image, audio, video, document, sticker,
	// gif, location, contacts, reaction or revoke.
	Type string `json:"type"`
	// Text is the message, or the caption of a media message.
	Text            string `json:"text"`
	Media           string `json:"media"`
	FileName        string `json:"fileName"`
	QuotedMessageID string `json:"quotedMessageId"`
	Emoji           string `json:"emoji"`
	TargetMessageID string `json:"targetMessageId"`
	// Location is the place of a `location` send.
	Location *OutgoingLocation `json:"location"`
	// Contacts are the cards of a `contacts` send.
	Contacts []OutgoingContact `json:"contacts"`
}

// OutgoingLocation is a pin. Latitude and longitude are pointers so that a
// missing one is not read as 0, a real place.
type OutgoingLocation struct {
	Latitude  *float64 `json:"latitude"`
	Longitude *float64 `json:"longitude"`
	Name      string   `json:"name"`
	Address   string   `json:"address"`
}

// OutgoingContact is one card. Phones are digits only, with the country code.
type OutgoingContact struct {
	Name   string   `json:"name"`
	Phones []string `json:"phones"`
}

// build turns the content into a WhatsApp message. Nothing is sent: uploading
// media is invisible to the recipient.
func (w *Worker) build(
	ctx context.Context, client *whatsmeow.Client, to types.JID, kind string, out Outgoing,
) (*waE2E.Message, error) {
	switch kind {
	case "reaction":
		target, err := w.reference(ctx, out.TargetMessageID)
		if err != nil {
			return nil, err
		}
		sender, err := types.ParseJID(target.SenderJID)
		if err != nil {
			return nil, permanent("message_not_found")
		}
		return client.BuildReaction(to, sender, target.WaID, out.Emoji), nil
	case "revoke":
		return w.revoke(ctx, client, to, out.TargetMessageID)
	}

	quote, err := w.quote(ctx, out.QuotedMessageID)
	if err != nil {
		return nil, err
	}
	switch kind {
	case "text":
		if quote == nil {
			return &waE2E.Message{Conversation: new(out.Text)}, nil
		}
		return &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{
			Text: new(out.Text), ContextInfo: quote,
		}}, nil
	case "location":
		return locationMessage(out.Location, quote)
	case "contacts":
		return contactsMessage(out.Contacts, quote)
	}

	mediaType, ok := map[string]whatsmeow.MediaType{
		"image":    whatsmeow.MediaImage,
		"video":    whatsmeow.MediaVideo,
		"audio":    whatsmeow.MediaAudio,
		"document": whatsmeow.MediaDocument,
		"sticker":  whatsmeow.MediaImage,
		"gif":      whatsmeow.MediaVideo,
	}[kind]
	if !ok {
		return nil, permanent("invalid_content")
	}
	source, err := w.fetcher.Load(ctx, out.Media)
	if err != nil {
		return nil, err
	}
	mimeType, ok := mediaMime(kind, source, out.FileName)
	if !ok {
		return nil, permanent("unsupported_media")
	}
	up, err := client.Upload(ctx, source.data, mediaType)
	if err != nil {
		return nil, err
	}
	return mediaMessage(kind, out, mimeType, source.data, up, quote), nil
}

// maxStickerBytes is what WhatsApp takes for an animated sticker; the API
// refuses a larger upload (`CHANNEL_MEDIA`), and this a larger URL.
const maxStickerBytes = 500 << 10

// mediaMessage describes an uploaded file. data is the file itself, read only
// to tell a sticker that moves.
func mediaMessage(
	kind string, out Outgoing, mimeType string, data []byte, up whatsmeow.UploadResponse, quote *waE2E.ContextInfo,
) *waE2E.Message {
	var caption *string
	if out.Text != "" {
		caption = &out.Text
	}
	switch kind {
	case "image":
		return &waE2E.Message{ImageMessage: &waE2E.ImageMessage{
			Caption: caption, Mimetype: &mimeType, ContextInfo: quote,
			URL: &up.URL, DirectPath: &up.DirectPath, MediaKey: up.MediaKey,
			FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: &up.FileLength,
		}}
	case "video":
		return &waE2E.Message{VideoMessage: &waE2E.VideoMessage{
			Caption: caption, Mimetype: &mimeType, ContextInfo: quote,
			URL: &up.URL, DirectPath: &up.DirectPath, MediaKey: up.MediaKey,
			FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: &up.FileLength,
		}}
	case "gif":
		// WhatsApp's GIF is an MP4 that plays in a loop, without sound.
		return &waE2E.Message{VideoMessage: &waE2E.VideoMessage{
			Caption: caption, Mimetype: &mimeType, GifPlayback: new(true), ContextInfo: quote,
			URL: &up.URL, DirectPath: &up.DirectPath, MediaKey: up.MediaKey,
			FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: &up.FileLength,
		}}
	case "sticker":
		// A sticker has no caption.
		return &waE2E.Message{StickerMessage: &waE2E.StickerMessage{
			Mimetype: &mimeType, IsAnimated: new(animatedWebP(data)), ContextInfo: quote,
			URL: &up.URL, DirectPath: &up.DirectPath, MediaKey: up.MediaKey,
			FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: &up.FileLength,
		}}
	case "audio":
		// Only Opus plays as a voice note; as one, anything else is silent on
		// some phones.
		return &waE2E.Message{AudioMessage: &waE2E.AudioMessage{
			Mimetype: &mimeType, PTT: new(strings.HasPrefix(mimeType, "audio/ogg")), ContextInfo: quote,
			URL: &up.URL, DirectPath: &up.DirectPath, MediaKey: up.MediaKey,
			FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: &up.FileLength,
		}}
	default:
		name := out.FileName
		if name == "" {
			name = "document"
		}
		return &waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{
			Caption: caption, Mimetype: &mimeType, FileName: &name, ContextInfo: quote,
			URL: &up.URL, DirectPath: &up.DirectPath, MediaKey: up.MediaKey,
			FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: &up.FileLength,
		}}
	}
}

// mediaMime trusts the bytes over what was declared. It returns false when they
// are not the kind of media being sent.
func mediaMime(kind string, source file, fileName string) (string, bool) {
	sniffed, _, _ := strings.Cut(http.DetectContentType(source.data), ";")
	declared, _, _ := strings.Cut(strings.ToLower(source.declared), ";")
	declared = strings.TrimSpace(declared)

	switch kind {
	case "image", "video":
		return sniffed, strings.HasPrefix(sniffed, kind+"/")
	case "sticker": // WhatsApp shows only WebP as a sticker, and only a small one
		return "image/webp", sniffed == "image/webp" && len(source.data) <= maxStickerBytes
	case "gif": // and only MP4 as a GIF: a real .gif must be converted first
		return "video/mp4", sniffed == "video/mp4"
	case "audio":
		switch {
		case sniffed == "application/ogg":
			return "audio/ogg; codecs=opus", true
		case sniffed == "video/mp4": // an .m4a has the same container
			return "audio/mp4", true
		case strings.HasPrefix(sniffed, "audio/"):
			return sniffed, true
		}
		// Raw MP3 and AAC frames often have no signature to sniff.
		return declared, sniffed == "application/octet-stream" && strings.HasPrefix(declared, "audio/")
	}
	if byName := mime.TypeByExtension(filepath.Ext(fileName)); byName != "" {
		plain, _, _ := strings.Cut(byName, ";")
		return plain, true
	}
	if declared != "" {
		return declared, true
	}
	return sniffed, true
}

// revoke deletes one of our messages for everyone. It must still be there, and
// be in the chat this row is addressed to: the API checked who may ask, but a
// row could point a chat at another chat's message.
func (w *Worker) revoke(
	ctx context.Context, client *whatsmeow.Client, to types.JID, id string,
) (*waE2E.Message, error) {
	target, err := w.find(ctx, id)
	if err != nil {
		return nil, err
	}
	if !target.Outbound || target.Deleted || target.ChatJID != to.String() {
		return nil, permanent("message_not_found")
	}
	// An empty sender is ours (BuildMessageKey reads nothing of the client).
	return client.BuildRevoke(to, types.EmptyJID, target.WaID), nil
}

func (w *Worker) quote(ctx context.Context, id string) (*waE2E.ContextInfo, error) {
	if id == "" {
		return nil, nil
	}
	stored, err := w.reference(ctx, id)
	if err != nil {
		return nil, err
	}
	original, err := wa.DecodeRaw(stored.Raw)
	if err != nil {
		return nil, permanent("message_not_found")
	}
	return &waE2E.ContextInfo{
		StanzaID:      &stored.WaID,
		Participant:   &stored.SenderJID,
		QuotedMessage: original,
	}, nil
}

// reference loads a message a quote or a reaction points to. One without its
// original (deleted, or purged since) cannot be pointed to.
func (w *Worker) reference(ctx context.Context, id string) (db.StoredMessage, error) {
	stored, err := w.find(ctx, id)
	if err == nil && stored.Raw == "" {
		err = permanent("message_not_found")
	}
	return stored, err
}

func (w *Worker) find(ctx context.Context, id string) (db.StoredMessage, error) {
	stored, err := w.store.FindMessage(ctx, w.deviceID, id)
	if errors.Is(err, db.ErrNotFound) {
		return stored, permanent("message_not_found")
	}
	return stored, err
}
