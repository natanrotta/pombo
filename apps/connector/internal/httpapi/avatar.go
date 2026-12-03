package httpapi

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/types"

	"pingo/connector/internal/session"
	"pingo/connector/internal/wa"
)

const (
	// avatarGap is the least time between two photos asked to WhatsApp by one
	// number. After a pairing they come by the hundred, and a burst of queries
	// is what a robot does.
	avatarGap = 3 * time.Second
	// maxAvatarBytes is far more than a profile photo, which WhatsApp shrinks.
	maxAvatarBytes = 2 << 20
)

var (
	errAvatarTooLarge = errors.New("the photo is too large")
	// errAvatarBusy is a turn that would come after its caller gives up: taking
	// it would only push every later one further.
	errAvatarBusy = errors.New("too many photos are waiting")
)

// pace hands out turns, one per gap for each key. A turn is taken even if its
// caller gives up: the gap is what WhatsApp sees.
type pace struct {
	gap  time.Duration
	mu   sync.Mutex
	next map[string]time.Time
}

func newPace(gap time.Duration) *pace {
	return &pace{gap: gap, next: make(map[string]time.Time)}
}

func (p *pace) wait(ctx context.Context, key string) error {
	p.mu.Lock()
	now := time.Now()
	at := now
	if next := p.next[key]; next.After(at) {
		at = next
	}
	if deadline, ok := ctx.Deadline(); ok && at.After(deadline) {
		p.mu.Unlock()
		return errAvatarBusy
	}
	p.next[key] = at.Add(p.gap)
	for other, next := range p.next {
		if next.Before(now) {
			delete(p.next, other) // a number that is quiet again
		}
	}
	p.mu.Unlock()

	delay := time.Until(at)
	if delay <= 0 {
		return nil
	}
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// avatarClient fetches from WhatsApp's own servers, and follows nothing else.
var avatarClient = &http.Client{
	Timeout: 30 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

// avatar answers with the photo of a person or a group, or 204 when there is
// none or the person hides it.
func (s *Server) avatar(ctx context.Context, r request) (any, error) {
	var body struct {
		JID string `json:"jid"`
	}
	if err := r.decode(&body); err != nil {
		return nil, err
	}
	jid, err := types.ParseJID(body.JID)
	if err != nil || !wa.IsConversation(jid) {
		return nil, errInvalid
	}
	client, err := r.online()
	if err != nil {
		return nil, err
	}
	return nil, s.writeAvatar(ctx, r, client, jid)
}

// ownAvatar answers with the device's own profile photo, or 204 when it has
// none.
func (s *Server) ownAvatar(ctx context.Context, r request) (any, error) {
	client, err := r.online()
	if err != nil {
		return nil, err
	}
	own, err := ownJID(client)
	if err != nil {
		return nil, err
	}
	return nil, s.writeAvatar(ctx, r, client, own)
}

// writeAvatar writes the photo of jid, or 204, at the pace of the number.
func (s *Server) writeAvatar(ctx context.Context, r request, client *whatsmeow.Client, jid types.JID) error {
	if err := s.avatars.wait(ctx, r.id); err != nil {
		return err
	}
	info, err := client.GetProfilePictureInfo(ctx, jid.ToNonAD(), &whatsmeow.GetProfilePictureParams{})
	if errors.Is(err, whatsmeow.ErrProfilePictureNotSet) ||
		errors.Is(err, whatsmeow.ErrProfilePictureUnauthorized) ||
		(err == nil && (info == nil || info.URL == "")) {
		r.w.WriteHeader(http.StatusNoContent)
		return nil
	}
	if err != nil {
		return err
	}
	data, mimeType, err := downloadAvatar(ctx, info.URL)
	if err != nil {
		return err
	}
	header := r.w.Header()
	header.Set("Content-Type", "application/octet-stream")
	header.Set("X-Media-Type", url.QueryEscape(mimeType))
	header.Set("Content-Length", strconv.Itoa(len(data)))
	_, _ = r.w.Write(data)
	return nil
}

// profile is the device's own WhatsApp profile, as the people it talks to see
// it.
type profile struct {
	JID   string `json:"jid"`
	Phone string `json:"phone"`
	// Name is the push name, or the business name of a business number.
	Name  string `json:"name,omitempty"`
	About string `json:"about,omitempty"`
}

// me answers with the device's own profile. The about is asked to WhatsApp;
// when it does not answer, the rest still comes.
func (s *Server) me(ctx context.Context, r request) (any, error) {
	client, err := r.online()
	if err != nil {
		return nil, err
	}
	own, err := ownJID(client)
	if err != nil {
		return nil, err
	}
	result := profile{JID: own.String(), Phone: own.User, Name: client.Store.PushName}
	if client.Store.BusinessName != "" {
		result.Name = client.Store.BusinessName
	}
	if infos, err := client.GetUserInfo(ctx, []types.JID{own}); err == nil {
		result.About = infos[own].Status
	} else {
		s.log.Warn("own about unavailable", "deviceId", r.id, "error", err)
	}
	return result, nil
}

// ownJID is the number of the session, without its device part.
func ownJID(client *whatsmeow.Client) (types.JID, error) {
	if client.Store == nil || client.Store.ID == nil {
		return types.JID{}, session.ErrNotConnected
	}
	return client.Store.ID.ToNonAD(), nil
}

// downloadAvatar reads a photo from the address WhatsApp gave, only if it is
// one of WhatsApp's own servers.
func downloadAvatar(ctx context.Context, address string) ([]byte, string, error) {
	if !isWhatsAppMedia(address) {
		return nil, "", errors.New("the photo is not on a WhatsApp server")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, "", errors.New("the photo address cannot be read")
	}
	resp, err := avatarClient.Do(req)
	if err != nil {
		// Not the original error: it quotes the address.
		return nil, "", errors.New("the photo could not be downloaded")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("the photo server answered %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxAvatarBytes+1))
	if err != nil {
		return nil, "", errors.New("the photo could not be downloaded")
	}
	if len(data) > maxAvatarBytes {
		return nil, "", errAvatarTooLarge
	}
	return data, resp.Header.Get("Content-Type"), nil
}

func isWhatsAppMedia(address string) bool {
	parsed, err := url.Parse(address)
	if err != nil || parsed.Scheme != "https" || parsed.Port() != "" {
		return false
	}
	host := parsed.Hostname()
	return host == "whatsapp.net" || strings.HasSuffix(host, ".whatsapp.net")
}
