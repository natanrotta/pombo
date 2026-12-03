package session

import (
	"go.mau.fi/whatsmeow/proto/waCompanionReg"
	"go.mau.fi/whatsmeow/proto/waWa6"
	"go.mau.fi/whatsmeow/store"
	"google.golang.org/protobuf/proto"
)

// HistoryDays is how far back a pairing with `sync_history` asks the phone to
// go (HISTORY_SYNC_DAYS in the API).
const HistoryDays = 90

// fullSyncPayload is the client payload of a pairing that asks the phone for
// the full history of the last HistoryDays days. whatsmeow's DeviceProps are
// one global for every session: this changes only this client's copy. A login
// with stored keys has no pairing data and is left as it is.
func fullSyncPayload(device *store.Device) func() *waWa6.ClientPayload {
	return func() *waWa6.ClientPayload {
		payload := device.GetClientPayload()
		pairing := payload.GetDevicePairingData()
		if pairing == nil {
			return payload
		}
		props, err := proto.Marshal(fullSyncProps(store.DeviceProps))
		if err == nil {
			pairing.DeviceProps = props
		}
		return payload
	}
}

// fullSyncProps returns a copy of base that requires the full sync, limited
// to HistoryDays.
func fullSyncProps(base *waCompanionReg.DeviceProps) *waCompanionReg.DeviceProps {
	props := proto.Clone(base).(*waCompanionReg.DeviceProps)
	props.RequireFullSync = proto.Bool(true)
	if props.HistorySyncConfig == nil {
		props.HistorySyncConfig = &waCompanionReg.DeviceProps_HistorySyncConfig{}
	}
	props.HistorySyncConfig.FullSyncDaysLimit = proto.Uint32(HistoryDays)
	return props
}
