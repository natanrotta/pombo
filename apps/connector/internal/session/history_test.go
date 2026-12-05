package session

import (
	"testing"
	"time"

	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waCompanionReg"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/proto/waHistorySync"
	"go.mau.fi/whatsmeow/proto/waWeb"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"go.mau.fi/whatsmeow/util/keys"
	"google.golang.org/protobuf/proto"
)

func TestAPairingWithHistoryAsksForNinetyDaysAndLeavesTheGlobalAlone(t *testing.T) {
	props := fullSyncProps(store.DeviceProps)
	if !props.GetRequireFullSync() || props.GetHistorySyncConfig().GetFullSyncDaysLimit() != HistoryDays {
		t.Errorf("props: %v", props)
	}
	if store.DeviceProps.GetRequireFullSync() || store.DeviceProps.GetHistorySyncConfig().FullSyncDaysLimit != nil {
		t.Error("the props of every other session changed")
	}
	if fullSyncProps(&waCompanionReg.DeviceProps{}).GetHistorySyncConfig().GetFullSyncDaysLimit() != HistoryDays {
		t.Error("props without a history config")
	}

	// Only the pairing payload carries the props.
	identity := keys.NewKeyPair()
	fresh := &store.Device{IdentityKey: identity, SignedPreKey: identity.CreateSignedPreKey(1)}
	payload := fullSyncPayload(fresh)()
	var sent waCompanionReg.DeviceProps
	if err := proto.Unmarshal(payload.GetDevicePairingData().GetDeviceProps(), &sent); err != nil || !sent.GetRequireFullSync() {
		t.Errorf("pairing payload: %v, %v", &sent, err)
	}
	identity2 := keys.NewKeyPair()
	paired := &store.Device{ID: &types.JID{User: "5511", Device: 1, Server: types.DefaultUserServer},
		IdentityKey: identity2, SignedPreKey: identity2.CreateSignedPreKey(1)}
	if fullSyncPayload(paired)().GetDevicePairingData() != nil {
		t.Error("a login carried pairing data")
	}
}

func historyEvent(syncType waHistorySync.HistorySync_HistorySyncType, progress uint32) *events.HistorySync {
	at := uint64(time.Now().Add(-24 * time.Hour).Unix())
	message := func(id string, fromMe bool, text string) *waHistorySync.HistorySyncMsg {
		return &waHistorySync.HistorySyncMsg{Message: &waWeb.WebMessageInfo{
			Key:              &waCommon.MessageKey{RemoteJID: new("77@lid"), FromMe: new(fromMe), ID: new(id)},
			Message:          &waE2E.Message{Conversation: new(text)},
			MessageTimestamp: new(at),
			Status:           waWeb.WebMessageInfo_READ.Enum(),
		}}
	}
	return &events.HistorySync{Data: &waHistorySync.HistorySync{
		SyncType: syncType.Enum(),
		Progress: new(progress),
		Conversations: []*waHistorySync.Conversation{{
			ID:   new("77@lid"),
			Name: new("Ana"),
			Messages: []*waHistorySync.HistorySyncMsg{
				message("H1", false, "oi"), message("H2", true, "olá"),
			},
		}},
	}}
}

// paired gives the harness the LID a paired client has: our messages in a LID
// chat are ours by it.
func (h *harness) paired() *harness {
	h.client.Store.LID = types.JID{User: "123", Device: 1, Server: types.HiddenUserServer}
	return h
}

func (h *harness) count(sql string) (n int) {
	h.t.Helper()
	if err := h.conn.QueryRow(h.t.Context(), sql, h.id).Scan(&n); err != nil {
		h.t.Fatal(err)
	}
	return
}

func TestWithoutTheFlagThePairingHistoryOnlySeedsTheChats(t *testing.T) {
	h := newHarness(t).paired()
	if !h.onEvent(h.client, historyEvent(waHistorySync.HistorySync_INITIAL_BOOTSTRAP, 40)) {
		t.Fatal("not acknowledged")
	}
	if n := h.count(`SELECT count(*) FROM chat WHERE device_id = $1`); n != 1 {
		t.Errorf("%d chats", n)
	}
	if n := h.count(`SELECT count(*) FROM message WHERE device_id = $1`); n != 0 {
		t.Errorf("%d messages stored without the flag", n)
	}
	if n := h.count(`SELECT count(*) FROM device_whatsapp WHERE device_id = $1 AND history_progress IS NOT NULL`); n != 0 {
		t.Errorf("%d imports", n)
	}
}

func TestWithTheFlagThePairingHistoryIsStoredAsReadWithItsProgress(t *testing.T) {
	h := newHarness(t).paired()
	if _, err := h.conn.Exec(h.t.Context(), `UPDATE device_whatsapp SET sync_history = true WHERE device_id = $1`, h.id); err != nil {
		t.Fatal(err)
	}
	if !h.onEvent(h.client, historyEvent(waHistorySync.HistorySync_FULL, 100)) {
		t.Fatal("not acknowledged")
	}
	if n := h.count(`SELECT count(*) FROM message WHERE device_id = $1`); n != 2 {
		t.Fatalf("%d messages", n)
	}
	if n := h.count(`SELECT unread_count FROM chat WHERE device_id = $1`); n != 0 {
		t.Errorf("%d unread", n)
	}
	if n := h.count(`SELECT count(*) FROM message WHERE device_id = $1 AND status = 'READ'`); n != 1 {
		t.Errorf("our message keeps its status: %d", n)
	}
	if n := h.count(`SELECT count(*) FROM device_event WHERE device_id = $1`); n != 0 {
		t.Errorf("%d events for the history", n)
	}
	if n := h.count(`SELECT count(*) FROM device_whatsapp WHERE device_id = $1 AND history_progress = 100 AND NOT sync_history`); n != 1 {
		t.Errorf("%d finished imports", n)
	}
}

func TestAnAnswerToARequestIsStoredWithoutTheFlag(t *testing.T) {
	h := newHarness(t).paired()
	if !h.onEvent(h.client, historyEvent(waHistorySync.HistorySync_ON_DEMAND, 0)) {
		t.Fatal("not acknowledged")
	}
	if n := h.count(`SELECT count(*) FROM message WHERE device_id = $1`); n != 2 {
		t.Errorf("%d messages", n)
	}
	if n := h.count(`SELECT count(*) FROM device_whatsapp WHERE device_id = $1 AND history_progress IS NOT NULL`); n != 0 {
		t.Errorf("an answer made %d pairing imports", n)
	}
}
