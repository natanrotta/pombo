package wa

import (
	"encoding/base64"
	"strings"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
)

// rawPrefix marks the bytes of the protobuf, in base64. JSON never starts with it.
const rawPrefix = "pb:"

// EncodeRaw turns the protobuf of a message into text that a person can read.
// JSON has no place for the fields that this version does not know, and refuses
// text that is not UTF-8. Quotes and retries need all of it, so whatever JSON
// would change is kept as the exact bytes. It never fails: a message that could
// not be encoded would be delivered again forever.
func EncodeRaw(raw []byte) string {
	var message, restored waE2E.Message
	if proto.Unmarshal(raw, &message) == nil {
		text, err := protojson.Marshal(&message)
		if err == nil && protojson.Unmarshal(text, &restored) == nil && proto.Equal(&message, &restored) {
			return string(text)
		}
	}
	return rawPrefix + base64.StdEncoding.EncodeToString(raw)
}

// DecodeRaw reads what EncodeRaw wrote, also in a newer version.
func DecodeRaw(text string) (*waE2E.Message, error) {
	var message waE2E.Message
	encoded, isBytes := strings.CutPrefix(text, rawPrefix)
	if !isBytes {
		err := protojson.UnmarshalOptions{DiscardUnknown: true}.Unmarshal([]byte(text), &message)
		return &message, err
	}
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err == nil {
		err = proto.Unmarshal(raw, &message)
	}
	return &message, err
}
