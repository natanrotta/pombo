// Package httpapi is the private API the Pingo API uses for what cannot wait in
// a table: pairing, lookups and media. It is never exposed to the internet.
package httpapi

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"

	"pingo/connector/internal/db"
	"pingo/connector/internal/session"
	"pingo/connector/internal/wa"
)

const (
	maxBody        = 16 << 10
	requestTimeout = 45 * time.Second
	mediaTimeout   = 2 * time.Minute
	// maxDownloads bounds the memory that files can take at once.
	maxDownloads = 2
)

type Server struct {
	manager *session.Manager
	db      *db.DB
	token   [sha256.Size]byte
	log     *slog.Logger
	// downloads has one slot per file that may be in memory.
	downloads chan struct{}
	// avatars spaces out the photos each number asks for.
	avatars *pace
}

func New(manager *session.Manager, database *db.DB, token string, log *slog.Logger) *Server {
	return &Server{
		manager: manager, db: database,
		token: sha256.Sum256([]byte(token)), log: log,
		downloads: make(chan struct{}, maxDownloads),
		avatars:   newPace(avatarGap),
	}
}

func (s *Server) Handler() http.Handler {
	private := http.NewServeMux()
	private.HandleFunc("GET /v1/status", s.status)
	private.HandleFunc("POST /v1/sessions/{id}/connect", s.handle(requestTimeout, s.connect))
	private.HandleFunc("POST /v1/sessions/{id}/pause", s.handle(requestTimeout, s.pause))
	private.HandleFunc("POST /v1/sessions/{id}/logout", s.handle(requestTimeout, s.logout))
	private.HandleFunc("GET /v1/sessions/{id}/pairing", s.handle(requestTimeout, s.pairing))
	private.HandleFunc("POST /v1/sessions/{id}/pairing-code", s.handle(requestTimeout, s.pairingCode))
	private.HandleFunc("GET /v1/sessions/{id}/groups", s.handle(requestTimeout, s.groups))
	private.HandleFunc("POST /v1/sessions/{id}/resolve", s.handle(requestTimeout, s.resolve))
	private.HandleFunc("POST /v1/sessions/{id}/read", s.handle(requestTimeout, s.read))
	private.HandleFunc("GET /v1/sessions/{id}/media/{messageID}", s.handle(mediaTimeout, s.media))
	private.HandleFunc("POST /v1/sessions/{id}/avatar", s.handle(mediaTimeout, s.avatar))
	private.HandleFunc("GET /v1/sessions/{id}/me", s.handle(requestTimeout, s.me))
	private.HandleFunc("GET /v1/sessions/{id}/me/avatar", s.handle(mediaTimeout, s.ownAvatar))
	private.HandleFunc("POST /v1/sessions/{id}/history", s.handle(requestTimeout, s.history))

	root := http.NewServeMux()
	root.HandleFunc("GET /healthz", s.health)
	root.Handle("/v1/", s.authenticate(private))
	return root
}

// health proves the process and its database. Sessions are left out on purpose:
// restarting the service because one number dropped would drop them all.
func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	if err := s.db.Ping(ctx); err != nil {
		http.Error(w, "database unavailable", http.StatusServiceUnavailable)
		return
	}
	_, _ = w.Write([]byte("ok"))
}

func (s *Server) status(w http.ResponseWriter, _ *http.Request) {
	total, connected := s.manager.Status()
	writeJSON(w, http.StatusOK, map[string]int{"sessions": total, "connected": connected})
}

// authenticate compares hashes, so neither the content nor the length of the
// token leaks through timing.
func (s *Server) authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		given, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		hash := sha256.Sum256([]byte(given))
		if !ok || subtle.ConstantTimeCompare(hash[:], s.token[:]) != 1 {
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		next.ServeHTTP(w, r)
	})
}

type request struct {
	*http.Request
	w       http.ResponseWriter
	session *session.Session
	id      string
}

// online returns the client, or ErrNotConnected.
func (r request) online() (*whatsmeow.Client, error) {
	client := r.session.Client()
	if client == nil {
		return nil, session.ErrNotConnected
	}
	return client, nil
}

func (r request) decode(into any) error {
	decoder := json.NewDecoder(http.MaxBytesReader(r.w, r.Body, maxBody))
	if err := decoder.Decode(into); err != nil {
		return errInvalid
	}
	return nil
}

var (
	errInvalid          = errors.New("invalid request")
	errMediaUnavailable = errors.New("the media is no longer available")
)

// handle runs fn with the device's session. fn returns the JSON body, or nil
// when it has already written the response.
func (s *Server) handle(
	timeout time.Duration, fn func(ctx context.Context, r request) (any, error),
) http.HandlerFunc {
	return func(w http.ResponseWriter, httpRequest *http.Request) {
		ctx, cancel := context.WithTimeout(httpRequest.Context(), timeout)
		defer cancel()
		id := httpRequest.PathValue("id")
		found, err := s.manager.Get(ctx, id)
		if err == nil {
			var body any
			body, err = fn(ctx, request{httpRequest, w, found, id})
			if err == nil {
				if body != nil {
					writeJSON(w, http.StatusOK, body)
				}
				return
			}
		}
		status, code := errorCode(err)
		if status >= 500 && status != http.StatusServiceUnavailable {
			// Only the route: the path and the query can carry a number.
			s.log.Error("request failed", "route", httpRequest.Pattern, "deviceId", id, "error", err)
		}
		writeError(w, status, code)
	}
}

func errorCode(err error) (int, string) {
	for target, response := range map[error]struct {
		status int
		code   string
	}{
		db.ErrNotFound:                             {http.StatusNotFound, "not_found"},
		errInvalid:                                 {http.StatusBadRequest, "invalid_request"},
		session.ErrNotConnected:                    {http.StatusConflict, "not_connected"},
		session.ErrAlreadyConnected:                {http.StatusConflict, "already_connected"},
		session.ErrAlreadyPaired:                   {http.StatusConflict, "already_paired"},
		session.ErrTempBanned:                      {http.StatusConflict, "temporarily_banned"},
		session.ErrPairingNotReady:                 {http.StatusServiceUnavailable, "pairing_unavailable"},
		session.ErrStopping:                        {http.StatusServiceUnavailable, "stopping"},
		errMediaUnavailable:                        {http.StatusGone, "media_unavailable"},
		session.ErrMediaTooLarge:                   {http.StatusRequestEntityTooLarge, "media_too_large"},
		errAvatarTooLarge:                          {http.StatusRequestEntityTooLarge, "media_too_large"},
		errAvatarBusy:                              {http.StatusTooManyRequests, "busy"},
		whatsmeow.ErrPhoneNumberTooShort:           {http.StatusBadRequest, "invalid_phone"},
		whatsmeow.ErrPhoneNumberIsNotInternational: {http.StatusBadRequest, "invalid_phone"},
	} {
		if errors.Is(err, target) {
			return response.status, response.code
		}
	}
	return http.StatusBadGateway, "whatsapp_error"
}

func (s *Server) connect(ctx context.Context, r request) (any, error) {
	return struct{}{}, r.session.Connect(ctx)
}

func (s *Server) pause(ctx context.Context, r request) (any, error) {
	return struct{}{}, r.session.Pause(ctx)
}

func (s *Server) logout(ctx context.Context, r request) (any, error) {
	return struct{}{}, r.session.Logout(ctx)
}

func (s *Server) pairing(_ context.Context, r request) (any, error) {
	var qr *string
	if code := r.session.QR(); code != "" {
		qr = &code
	}
	return map[string]*string{"qr": qr}, nil
}

func (s *Server) pairingCode(ctx context.Context, r request) (any, error) {
	var body struct {
		Phone string `json:"phone"`
	}
	if err := r.decode(&body); err != nil {
		return nil, err
	}
	code, err := r.session.PairingCode(ctx, body.Phone)
	return map[string]string{"code": code}, err
}

type group struct {
	JID  string `json:"jid"`
	Name string `json:"name"`
}

func (s *Server) groups(ctx context.Context, r request) (any, error) {
	client, err := r.online()
	if err != nil {
		return nil, err
	}
	joined, err := client.GetJoinedGroups(ctx)
	if err != nil {
		return nil, err
	}
	groups := make([]group, 0, len(joined))
	for _, info := range joined {
		groups = append(groups, group{JID: info.JID.String(), Name: info.Name})
	}
	return map[string][]group{"groups": groups}, nil
}

type resolved struct {
	Exists bool   `json:"exists"`
	JID    string `json:"jid,omitempty"`
	Phone  string `json:"phone,omitempty"`
}

// resolve asks WhatsApp for the real address of a number. It is not always what
// was typed: Brazilian numbers exist with and without the ninth digit.
func (s *Server) resolve(ctx context.Context, r request) (any, error) {
	var body struct {
		Phone string `json:"phone"`
	}
	if err := r.decode(&body); err != nil {
		return nil, err
	}
	if !isDigits(body.Phone) {
		return nil, errInvalid
	}
	client, err := r.online()
	if err != nil {
		return nil, err
	}
	results, err := client.IsOnWhatsApp(ctx, []string{"+" + body.Phone})
	if err != nil {
		return nil, err
	}
	if len(results) == 0 || !results[0].IsIn {
		return resolved{}, nil
	}
	chat, err := wa.CanonicalChat(ctx, client.Store.LIDs, results[0].JID, results[0].PhoneNumber)
	if err != nil {
		return nil, err
	}
	return resolved{Exists: true, JID: chat.JID, Phone: chat.Phone}, nil
}

// maxReceipts bounds one request: the API sends at most the newest 300.
const maxReceipts = 500

// receipt is a received message whose read receipt Pingo owes.
type receipt struct {
	ID     string `json:"id"`
	Sender string `json:"sender"`
}

// read sends the receipts of messages that the API already marked as read in
// Postgres, the source of truth: nothing is written here, and an offline
// session answers not_connected without touching the read.
func (s *Server) read(ctx context.Context, r request) (any, error) {
	var body struct {
		ChatJID  string    `json:"chatJid"`
		Messages []receipt `json:"messages"`
	}
	if err := r.decode(&body); err != nil {
		return nil, err
	}
	chat, err := types.ParseJID(body.ChatJID)
	if err != nil || !wa.IsConversation(chat) {
		return nil, errInvalid
	}
	bySender, err := receiptsBySender(body.Messages)
	if err != nil {
		return nil, err
	}
	client, err := r.online()
	if err != nil {
		return nil, err
	}
	now := time.Now()
	for sender, ids := range bySender {
		if err := client.MarkRead(ctx, ids, now, chat, sender); err != nil {
			return nil, err
		}
	}
	return map[string]int{"sent": len(body.Messages)}, nil
}

// receiptsBySender groups the receipts: in a group, one covers the messages of
// one sender. A private chat's have no sender, or the chat's own JID.
func receiptsBySender(messages []receipt) (map[types.JID][]types.MessageID, error) {
	if len(messages) == 0 || len(messages) > maxReceipts {
		return nil, errInvalid
	}
	bySender := make(map[types.JID][]types.MessageID)
	for _, message := range messages {
		if message.ID == "" {
			return nil, errInvalid
		}
		sender := types.EmptyJID
		if message.Sender != "" {
			parsed, err := types.ParseJID(message.Sender)
			if err != nil {
				return nil, errInvalid
			}
			sender = parsed
		}
		bySender[sender] = append(bySender[sender], message.ID)
	}
	return bySender, nil
}

// maxHistoryCount bounds one request: whatsmeow recommends 50 at a time.
const maxHistoryCount = 100

type historyAnswer struct {
	Requested bool       `json:"requested"`
	OldestAt  *time.Time `json:"oldestAt,omitempty"`
}

// history asks the phone for up to `count` messages of a chat before the oldest
// one stored. The phone answers later, with an ON_DEMAND history sync that the
// session stores. A chat with no message to start from asks nothing.
func (s *Server) history(ctx context.Context, r request) (any, error) {
	var body struct {
		ChatJID string `json:"chatJid"`
		Count   int    `json:"count"`
	}
	if err := r.decode(&body); err != nil {
		return nil, err
	}
	chat, err := types.ParseJID(body.ChatJID)
	if err != nil || !wa.IsConversation(chat) || body.Count < 1 || body.Count > maxHistoryCount {
		return nil, errInvalid
	}
	client, err := r.online()
	if err != nil {
		return nil, err
	}
	oldest, err := s.db.OldestMessage(ctx, r.id, chat.String())
	if errors.Is(err, db.ErrNotFound) {
		return historyAnswer{}, nil
	}
	if err != nil {
		return nil, err
	}
	request := client.BuildHistorySyncRequest(historyAnchor(chat, oldest), body.Count)
	if _, err := client.SendPeerMessage(ctx, request); err != nil {
		return nil, err
	}
	at := oldest.At.UTC()
	return historyAnswer{Requested: true, OldestAt: &at}, nil
}

// historyAnchor is the message the phone answers with what came before.
func historyAnchor(chat types.JID, oldest db.Oldest) *types.MessageInfo {
	return &types.MessageInfo{
		MessageSource: types.MessageSource{Chat: chat, IsFromMe: oldest.FromMe},
		ID:            oldest.WaID,
		Timestamp:     oldest.At,
	}
}

func (s *Server) media(ctx context.Context, r request) (any, error) {
	stored, err := s.db.FindMessage(ctx, r.id, r.PathValue("messageID"))
	if err != nil {
		return nil, err
	}
	if stored.Raw == "" { // deleted, or its original was purged
		return nil, db.ErrNotFound
	}
	message, err := wa.DecodeRaw(stored.Raw)
	if err != nil {
		// Not the original error, which can quote the message.
		return nil, errors.New("the stored message cannot be read")
	}
	file, mimeType, name := attachment(message)
	if file == nil {
		return nil, db.ErrNotFound
	}
	// What the sender declared. The download itself is limited too, in case it
	// is a lie (see session.MaxMediaBytes).
	if file.GetFileLength() > session.MaxMediaBytes {
		return nil, session.ErrMediaTooLarge
	}
	client, err := r.online()
	if err != nil {
		return nil, err
	}
	select {
	case s.downloads <- struct{}{}:
		defer func() { <-s.downloads }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	data, err := client.Download(ctx, file)
	if errors.Is(err, whatsmeow.ErrMediaDownloadFailedWith403) ||
		errors.Is(err, whatsmeow.ErrMediaDownloadFailedWith404) ||
		errors.Is(err, whatsmeow.ErrMediaDownloadFailedWith410) {
		return nil, errMediaUnavailable
	}
	if err != nil {
		return nil, err
	}

	header := r.w.Header()
	// The type and the name come from a stranger. The API decides how to serve
	// the bytes; here they travel as opaque data.
	header.Set("Content-Type", "application/octet-stream")
	header.Set("X-Media-Type", url.QueryEscape(mimeType))
	header.Set("X-Media-Name", url.QueryEscape(name))
	header.Set("Content-Length", strconv.Itoa(len(data)))
	_, _ = r.w.Write(data)
	return nil, nil
}

type downloadable interface {
	whatsmeow.DownloadableMessage
	GetFileLength() uint64
}

func attachment(m *waE2E.Message) (file downloadable, mimeType, name string) {
	switch {
	case m.ImageMessage != nil:
		return m.ImageMessage, m.ImageMessage.GetMimetype(), ""
	case m.VideoMessage != nil:
		return m.VideoMessage, m.VideoMessage.GetMimetype(), ""
	case m.AudioMessage != nil:
		return m.AudioMessage, m.AudioMessage.GetMimetype(), ""
	case m.DocumentMessage != nil:
		return m.DocumentMessage, m.DocumentMessage.GetMimetype(), m.DocumentMessage.GetFileName()
	case m.StickerMessage != nil:
		return m.StickerMessage, m.StickerMessage.GetMimetype(), ""
	}
	return nil, "", ""
}

func isDigits(s string) bool {
	if len(s) < 8 || len(s) > 15 {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, map[string]string{"error": code})
}
