package outbox

import (
	"encoding/binary"
	"fmt"
	"math"
	"strings"

	"go.mau.fi/whatsmeow/proto/waE2E"
)

// maxContacts is what one send may share, as the phone allows.
const maxContacts = 10

// locationMessage is a pin. A missing or impossible coordinate is refused: it
// would show a pin somewhere else.
func locationMessage(place *OutgoingLocation, quote *waE2E.ContextInfo) (*waE2E.Message, error) {
	if place == nil || place.Latitude == nil || place.Longitude == nil {
		return nil, permanent("invalid_content")
	}
	lat, long := *place.Latitude, *place.Longitude
	if math.IsNaN(lat) || math.IsNaN(long) || math.Abs(lat) > 90 || math.Abs(long) > 180 {
		return nil, permanent("invalid_content")
	}
	return &waE2E.Message{LocationMessage: &waE2E.LocationMessage{
		DegreesLatitude: &lat, DegreesLongitude: &long,
		Name: optional(place.Name), Address: optional(place.Address), ContextInfo: quote,
	}}, nil
}

// contactsMessage shares cards as WhatsApp does: one is a ContactMessage, more
// are a ContactsArrayMessage.
func contactsMessage(contacts []OutgoingContact, quote *waE2E.ContextInfo) (*waE2E.Message, error) {
	if len(contacts) == 0 || len(contacts) > maxContacts {
		return nil, permanent("invalid_content")
	}
	cards := make([]*waE2E.ContactMessage, 0, len(contacts))
	for _, contact := range contacts {
		vcard, ok := vCard(contact)
		if !ok {
			return nil, permanent("invalid_content")
		}
		cards = append(cards, &waE2E.ContactMessage{DisplayName: new(contact.Name), Vcard: &vcard})
	}
	if len(cards) == 1 {
		cards[0].ContextInfo = quote
		return &waE2E.Message{ContactMessage: cards[0]}, nil
	}
	return &waE2E.Message{ContactsArrayMessage: &waE2E.ContactsArrayMessage{
		// The first name and how many more: no language to pick for the recipient.
		DisplayName: new(fmt.Sprintf("%s +%d", cards[0].GetDisplayName(), len(cards)-1)), Contacts: cards, ContextInfo: quote,
	}}, nil
}

// vCard writes a card (vCard 3.0), each number with its WhatsApp id, so that the
// phone offers "Message". False for a card without a name, or with a number that
// is not only digits: it would break the lines of the card.
func vCard(contact OutgoingContact) (string, bool) {
	if strings.TrimSpace(contact.Name) == "" {
		return "", false
	}
	var card strings.Builder
	name := vCardText.Replace(contact.Name)
	// N is required by vCard 3.0; the whole name goes as the given one.
	card.WriteString("BEGIN:VCARD\nVERSION:3.0\nN:;" + name + ";;;\nFN:" + name + "\n")
	for _, phone := range contact.Phones {
		if phone == "" || strings.Trim(phone, "0123456789") != "" {
			return "", false
		}
		card.WriteString("TEL;type=CELL;waid=" + phone + ":+" + phone + "\n")
	}
	card.WriteString("END:VCARD")
	return card.String(), true
}

// vCardText escapes a text value (RFC 6350, 3.4): a backslash, a comma, a
// semicolon and a line break.
var vCardText = strings.NewReplacer(`\`, `\\`, ",", `\,`, ";", `\;`, "\r\n", `\n`, "\r", `\n`, "\n", `\n`)

// animatedWebP reports a WebP that moves: its VP8X header has the animation
// flag, or it has an ANIM chunk. Anything it cannot read is a still image.
func animatedWebP(data []byte) bool {
	if len(data) < 12 || string(data[0:4]) != "RIFF" || string(data[8:12]) != "WEBP" {
		return false
	}
	const animationFlag = 0x02
	for at := 12; at+8 <= len(data); {
		fourCC := string(data[at : at+4])
		size := int(binary.LittleEndian.Uint32(data[at+4 : at+8]))
		body := at + 8
		switch {
		case fourCC == "ANIM", fourCC == "ANMF":
			return true
		case fourCC == "VP8X" && body < len(data) && data[body]&animationFlag != 0:
			return true
		case size > len(data):
			return false
		}
		at = body + size + size%2 // chunks are padded to an even size
	}
	return false
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
