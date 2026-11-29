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
	"google.golang.org/protobuf/proto"

	"pingo/connector/internal/db"
)

// Outgoing is the content the API sealed into the row (OutgoingContent in the
// API's messaging module). Message references are Pingo ids.
type Outgoing struct {
	// Text is the message, or the caption of a media message.
	Text            string `json:"text"`
	Media           string `json:"media"`
	FileName        string `json:"fileName"`
	QuotedMessageID string `json:"quotedMessageId"`
	Emoji           string `json:"emoji"`
	TargetMessageID string `json:"targetMessageId"`
}

// build turns the content into a WhatsApp message. Nothing is sent: uploading
// media is invisible to the recipient.
func (w *Worker) build(
	ctx context.Context, client *whatsmeow.Client, to types.JID, kind string, out Outgoing,
) (*waE2E.Message, error) {
	if kind == "reaction" {
		target, err := w.reference(ctx, out.TargetMessageID)
		if err != nil {
			return nil, err
		}
		sender, err := types.ParseJID(target.SenderJID)
		if err != nil {
			return nil, permanent("message_not_found")
		}
		return client.BuildReaction(to, sender, target.WaID, out.Emoji), nil
	}

	quote, err := w.quote(ctx, out.QuotedMessageID)
	if err != nil {
		return nil, err
	}
	if kind == "text" {
		if quote == nil {
			return &waE2E.Message{Conversation: new(out.Text)}, nil
		}
		return &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{
			Text: new(out.Text), ContextInfo: quote,
		}}, nil
	}

	mediaType, ok := map[string]whatsmeow.MediaType{
		"image":    whatsmeow.MediaImage,
		"video":    whatsmeow.MediaVideo,
		"audio":    whatsmeow.MediaAudio,
		"document": whatsmeow.MediaDocument,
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
	return mediaMessage(kind, out, mimeType, up, quote), nil
}

func mediaMessage(
	kind string, out Outgoing, mimeType string, up whatsmeow.UploadResponse, quote *waE2E.ContextInfo,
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

func (w *Worker) quote(ctx context.Context, id string) (*waE2E.ContextInfo, error) {
	if id == "" {
		return nil, nil
	}
	stored, err := w.reference(ctx, id)
	if err != nil {
		return nil, err
	}
	raw, err := w.box.Open(w.deviceID, stored.Raw)
	if err != nil {
		return nil, permanent("message_not_found")
	}
	var original waE2E.Message
	if err := proto.Unmarshal(raw, &original); err != nil {
		return nil, permanent("message_not_found")
	}
	return &waE2E.ContextInfo{
		StanzaID:      &stored.WaID,
		Participant:   &stored.SenderJID,
		QuotedMessage: &original,
	}, nil
}

// reference loads a message the send points to. It may have been purged since.
func (w *Worker) reference(ctx context.Context, id string) (db.StoredMessage, error) {
	stored, err := w.store.FindMessage(ctx, w.deviceID, id)
	if errors.Is(err, db.ErrNotFound) {
		return stored, permanent("message_not_found")
	}
	return stored, err
}
