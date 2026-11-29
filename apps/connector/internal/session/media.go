package session

import (
	"errors"
	"io"
	"net/http"
)

// MaxMediaBytes is the largest file of a message that is downloaded.
const MaxMediaBytes = 64 << 20

// ErrMediaTooLarge reports a file larger than MaxMediaBytes.
var ErrMediaTooLarge = errors.New("the media is too large")

// encryptionOverhead is more than the padding and the MAC that come with a file.
const encryptionOverhead = 1 << 10

// cappedTransport limits what whatsmeow reads from the media servers. The size
// in a message is whatever its sender wrote, and whatsmeow reads the whole
// answer into memory: without a limit, one lying message could end this process
// and take every session with it.
type cappedTransport struct {
	base  http.RoundTripper
	limit int64
}

func (t cappedTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	resp, err := t.base.RoundTrip(req)
	if err != nil {
		return nil, err
	}
	if resp.ContentLength > t.limit {
		_ = resp.Body.Close()
		return nil, ErrMediaTooLarge
	}
	resp.Body = &cappedBody{ReadCloser: resp.Body, left: t.limit}
	return resp, nil
}

type cappedBody struct {
	io.ReadCloser
	left int64
}

func (b *cappedBody) Read(p []byte) (int, error) {
	// One byte past the limit tells a file that fits from one that does not.
	if int64(len(p)) > b.left+1 {
		p = p[:b.left+1]
	}
	n, err := b.ReadCloser.Read(p)
	if int64(n) > b.left {
		return int(b.left), ErrMediaTooLarge
	}
	b.left -= int64(n)
	return n, err
}

func newMediaHTTPClient() *http.Client {
	client := newHTTPClient()
	client.Transport = cappedTransport{base: client.Transport, limit: MaxMediaBytes + encryptionOverhead}
	return client
}
