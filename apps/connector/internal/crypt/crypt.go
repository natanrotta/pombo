// Package crypt opens the content that was stored encrypted (AES-256-GCM), only
// for `connector convert-content`. The API seals its secrets in the same format,
// in Node; testdata/vector.json pins the two together.
package crypt

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
)

const (
	prefix    = "v1."
	keyBytes  = 32
	aadPrefix = "pingo:"
)

// ErrMalformed means the value was not produced by Seal.
var ErrMalformed = errors.New("malformed sealed value")

type Box struct {
	aead cipher.AEAD
}

// New takes the key in base64 (MESSAGE_ENCRYPTION_KEY).
func New(keyBase64 string) (*Box, error) {
	key, err := base64.StdEncoding.DecodeString(keyBase64)
	if err != nil || len(key) != keyBytes {
		return nil, fmt.Errorf("the encryption key must be %d bytes in base64", keyBytes)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &Box{aead: aead}, nil
}

// Seal is only for tests: nothing new is encrypted here. It binds the value to
// its device, so it does not open in another one's row.
func (b *Box) Seal(deviceID string, plaintext []byte) (string, error) {
	nonce := make([]byte, b.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	sealed := b.aead.Seal(nonce, nonce, plaintext, []byte(aadPrefix+deviceID))
	return prefix + base64.StdEncoding.EncodeToString(sealed), nil
}

func (b *Box) Open(deviceID, value string) ([]byte, error) {
	encoded, ok := strings.CutPrefix(value, prefix)
	if !ok {
		return nil, ErrMalformed
	}
	sealed, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(sealed) < b.aead.NonceSize()+b.aead.Overhead() {
		return nil, ErrMalformed
	}
	nonce, ciphertext := sealed[:b.aead.NonceSize()], sealed[b.aead.NonceSize():]
	return b.aead.Open(nil, nonce, ciphertext, []byte(aadPrefix+deviceID))
}
