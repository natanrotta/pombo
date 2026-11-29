package outbox

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"syscall"
	"time"
)

// MaxMediaBytes bounds what is held in memory for one send.
const MaxMediaBytes = 32 << 20

var errBlockedAddress = errors.New("the address is not public")

// Fetcher downloads the media of a send. The URL comes from an API client or an
// agent, so it can point anywhere: the check runs on the IP of every connection,
// redirects included, after DNS. Checking the host name first would lose to DNS
// rebinding.
type Fetcher struct {
	client *http.Client
	max    int64
}

func NewFetcher() *Fetcher { return newFetcher(isPublic, MaxMediaBytes) }

func newFetcher(allowed func(netip.Addr) bool, max int64) *Fetcher {
	dialer := &net.Dialer{
		Timeout: 10 * time.Second,
		Control: func(_, address string, _ syscall.RawConn) error {
			target, err := netip.ParseAddrPort(address)
			if err != nil || !allowed(target.Addr()) {
				return errBlockedAddress
			}
			return nil
		},
	}
	return &Fetcher{
		max: max,
		client: &http.Client{
			Timeout: 60 * time.Second,
			Transport: &http.Transport{
				// No proxy: it would connect for us, past the check above.
				Proxy:                 nil,
				DialContext:           dialer.DialContext,
				TLSHandshakeTimeout:   10 * time.Second,
				ResponseHeaderTimeout: 20 * time.Second,
				DisableKeepAlives:     true,
			},
			CheckRedirect: func(_ *http.Request, via []*http.Request) error {
				if len(via) >= 3 {
					return errors.New("too many redirects")
				}
				return nil
			},
		},
	}
}

type file struct {
	data []byte
	// declared is what the server or the data URL said. It can be wrong.
	declared string
}

// Load takes an http(s) URL, a data URL or plain base64.
func (f *Fetcher) Load(ctx context.Context, source string) (file, error) {
	lower := strings.ToLower(source)
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") {
		return f.download(ctx, source)
	}
	var result file
	if strings.HasPrefix(lower, "data:") {
		header, body, ok := strings.Cut(source, ",")
		if !ok {
			return file{}, permanent("invalid_media")
		}
		result.declared, _, _ = strings.Cut(header[len("data:"):], ";")
		source = body
	}
	data, err := base64.StdEncoding.DecodeString(source)
	if err != nil || len(data) == 0 {
		return file{}, permanent("invalid_media")
	}
	if int64(len(data)) > f.max {
		return file{}, permanent("media_too_large")
	}
	result.data = data
	return result, nil
}

func (f *Fetcher) download(ctx context.Context, url string) (file, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return file{}, permanent("invalid_media")
	}
	response, err := f.client.Do(request)
	if errors.Is(err, errBlockedAddress) {
		return file{}, permanent("media_url_blocked")
	}
	if err != nil {
		// The error text has the URL, which may carry a signature.
		return file{}, errors.New("media download failed")
	}
	defer response.Body.Close()

	switch {
	case response.StatusCode >= 500 || response.StatusCode == http.StatusTooManyRequests:
		return file{}, fmt.Errorf("media download returned %d", response.StatusCode)
	case response.StatusCode != http.StatusOK:
		return file{}, permanent("media_unavailable")
	case response.ContentLength > f.max:
		return file{}, permanent("media_too_large")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, f.max+1))
	if err != nil {
		return file{}, errors.New("media download was interrupted")
	}
	if int64(len(data)) > f.max {
		return file{}, permanent("media_too_large")
	}
	if len(data) == 0 {
		return file{}, permanent("media_unavailable")
	}
	return file{data: data, declared: response.Header.Get("Content-Type")}, nil
}

// notPublic lists what IsGlobalUnicast still lets through. The IPv6 entries that
// embed an IPv4 address would otherwise reach a private one through a gateway.
var notPublic = func() []netip.Prefix {
	var prefixes []netip.Prefix
	for _, prefix := range []string{
		"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "198.18.0.0/15",
		"198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4",
		"::/96", "64:ff9b::/96", "64:ff9b:1::/48", "100::/64", "2001::/32", "2001:db8::/32",
		"2002::/16", "fec0::/10",
	} {
		prefixes = append(prefixes, netip.MustParsePrefix(prefix))
	}
	return prefixes
}()

func isPublic(addr netip.Addr) bool {
	addr = addr.Unmap().WithZone("")
	if !addr.IsGlobalUnicast() || addr.IsPrivate() {
		return false
	}
	for _, prefix := range notPublic {
		if prefix.Contains(addr) {
			return false
		}
	}
	return true
}
