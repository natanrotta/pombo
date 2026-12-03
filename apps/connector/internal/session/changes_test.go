package session

import (
	"slices"
	"testing"

	"go.mau.fi/whatsmeow/types"

	"pingo/connector/internal/db"
	"pingo/connector/internal/wa"
)

func TestOnlyTheAuthorChangesAMessage(t *testing.T) {
	person := db.Chat{JID: "ana@lid"}
	group := db.Chat{JID: "g@g.us", IsGroup: true}
	ana := types.NewJID("ana", types.HiddenUserServer)
	anaPhone := types.NewJID("5511", types.DefaultUserServer)
	anaDevice := types.JID{User: "ana", Server: types.HiddenUserServer, Device: 3}
	change := func(kind string, targetFromMe bool) wa.Change {
		return wa.Change{Kind: kind, TargetWaID: "T", TargetFromMe: targetFromMe}
	}

	for _, tc := range []struct {
		name     string
		chat     db.Chat
		change   wa.Change
		info     types.MessageInfo
		ok       bool
		outbound bool
		authors  []string
	}{
		{"our phone edits ours", person, change(wa.ChangeEdited, true),
			types.MessageInfo{MessageSource: types.MessageSource{IsFromMe: true}}, true, true, nil},
		{"the person deletes theirs", person, change(wa.ChangeDeleted, true),
			types.MessageInfo{MessageSource: types.MessageSource{Sender: ana}}, true, false, nil},
		{"the person cannot touch ours", person, change(wa.ChangeDeleted, false),
			types.MessageInfo{MessageSource: types.MessageSource{Sender: ana}}, false, false, nil},
		{"our phone cannot edit the person's", person, change(wa.ChangeEdited, false),
			types.MessageInfo{MessageSource: types.MessageSource{IsFromMe: true}}, false, false, nil},
		{"our phone, as admin, deletes a member's", group, change(wa.ChangeDeleted, false),
			types.MessageInfo{MessageSource: types.MessageSource{IsFromMe: true, IsGroup: true}}, true, false, nil},
		{"our phone cannot delete the person's outside a group", person, change(wa.ChangeDeleted, false),
			types.MessageInfo{MessageSource: types.MessageSource{IsFromMe: true}}, false, false, nil},
		{"a member changes only what they wrote", group, change(wa.ChangeEdited, true),
			types.MessageInfo{MessageSource: types.MessageSource{Sender: anaDevice, SenderAlt: anaPhone, IsGroup: true}},
			true, false, []string{"ana@lid", "5511@s.whatsapp.net"}},
		{"another admin's delete is left out", group, change(wa.ChangeDeleted, false),
			types.MessageInfo{MessageSource: types.MessageSource{Sender: ana, IsGroup: true}}, false, false, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := changeTarget(tc.chat, tc.change, tc.info)
			if ok != tc.ok {
				t.Fatalf("ok = %v", ok)
			}
			if !ok {
				return
			}
			if got.ChatJID != tc.chat.JID || got.WaID != "T" || got.Outbound != tc.outbound || !slices.Equal(got.Authors, tc.authors) {
				t.Errorf("got %+v", got)
			}
		})
	}
}
