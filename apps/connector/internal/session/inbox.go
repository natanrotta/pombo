package session

import (
	"context"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waWeb"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"

	"pingo/connector/internal/db"
	"pingo/connector/internal/outbox"
	"pingo/connector/internal/wa"
)

func (s *Session) onMessage(client *whatsmeow.Client, e *events.Message) bool {
	if e.Info.IsFromMe {
		s.ownDeviceSeen(e.Info.Sender, e.Info.Timestamp)
	}
	if !wa.IsConversation(e.Info.Chat) {
		return true
	}
	change, isChange := wa.ChangeOf(e.Message)
	kind, content, ok := wa.Extract(e.Message)
	if !ok && !isChange {
		return true
	}

	ctx, cancel := context.WithTimeout(context.Background(), dbTimeout)
	defer cancel()
	alt := e.Info.SenderAlt
	if e.Info.IsFromMe {
		alt = e.Info.RecipientAlt
	}
	if e.Info.IsGroup {
		alt = types.EmptyJID
	}
	chat, err := wa.CanonicalChat(ctx, client.Store.LIDs, e.Info.Chat, alt)
	if err != nil {
		s.log.Error("could not identify the chat; the message will be redelivered", "error", err)
		return false
	}
	if isChange {
		return s.saveChange(ctx, chat, change, e.Info)
	}
	if !e.Info.IsFromMe && !chat.IsGroup {
		chat.Name = e.Info.PushName
	}
	if content.Reaction != nil {
		// Not a message: it is kept on the message it reacts to. In a group the
		// member may come by phone or by LID: one canonical JID, as for a chat.
		var member string
		if chat.IsGroup && !e.Info.IsFromMe {
			who, err := wa.CanonicalChat(ctx, client.Store.LIDs, e.Info.Sender, e.Info.SenderAlt)
			if err != nil {
				s.log.Error("could not identify who reacted; the reaction will be redelivered", "error", err)
				return false
			}
			member = who.JID
		}
		return s.saveReaction(ctx, outbox.ReactionOf(
			chat, *content.Reaction, e.Info.IsFromMe,
			e.Info.Sender.ToNonAD().String(), member, e.Info.PushName, e.Info.Timestamp))
	}
	raw, err := proto.Marshal(e.Message)
	if err != nil {
		s.log.Error("could not encode a message", "error", err)
		return true // a redelivery would fail the same way
	}
	message, err := outbox.Fill(db.Message{
		Chat: chat, WaID: e.Info.ID,
		// Quotes and read receipts need the address as it arrived.
		SenderJID:  e.Info.Sender.ToNonAD().String(),
		SenderName: e.Info.PushName, FromMe: e.Info.IsFromMe,
		Type: kind, IsForwarded: wa.IsForwarded(e.Message), SentAt: e.Info.Timestamp,
	}, content, raw)
	if err != nil {
		s.log.Error("could not encode a message; it will be redelivered", "error", err)
		return false
	}
	if err := s.deps.db.SaveMessage(ctx, s.id, *message); err != nil {
		if db.IsPermanent(err) {
			// It would fail the same way every time, and reconnecting for it would
			// never end.
			s.log.Error("a message cannot be stored and was skipped", "error", err)
			return true
		}
		s.log.Error("could not save a message; it will be redelivered", "error", err)
		return false
	}
	if chat.IsGroup {
		s.fetchGroupName(client, e.Info.Chat)
	}
	return true
}

// saveChange applies an edit or a delete for everyone. It follows the rules of a
// received message: saved first, acknowledged after.
func (s *Session) saveChange(ctx context.Context, chat db.Chat, change wa.Change, info types.MessageInfo) bool {
	target, ok := changeTarget(chat, change, info)
	if !ok {
		return true
	}
	if change.At.IsZero() {
		change.At = info.Timestamp
	}
	target.Kind, target.Text, target.At = change.Kind, change.Text, change.At
	err := s.deps.db.ApplyChange(ctx, s.id, target)
	if err != nil {
		if db.IsPermanent(err) {
			s.log.Error("a change of a message cannot be stored and was skipped", "error", err)
			return true
		}
		s.log.Error("could not save a change of a message; it will be redelivered", "error", err)
		return false
	}
	return true
}

// changeTarget says which message a change may touch (rule 13). Our phone
// changes ours, and as a group admin deletes anybody's. Anyone else changes only
// what they wrote: in a group, by who sent it, and never one of ours. A delete
// by another admin cannot be proved here, so it is left out.
func changeTarget(chat db.Chat, change wa.Change, info types.MessageInfo) (db.MessageChange, bool) {
	target := db.MessageChange{ChatJID: chat.JID, WaID: change.TargetWaID}
	switch {
	case info.IsFromMe && change.TargetFromMe:
		target.Outbound = true
	case info.IsFromMe:
		if change.Kind != wa.ChangeDeleted || !chat.IsGroup {
			return target, false
		}
	case change.TargetFromMe:
		if chat.IsGroup {
			target.Authors = []string{info.Sender.ToNonAD().String()}
			if !info.SenderAlt.IsEmpty() {
				target.Authors = append(target.Authors, info.SenderAlt.ToNonAD().String())
			}
		}
	default:
		return target, false
	}
	return target, true
}

// onPicture asks for the photo of a person or a group again: it changed, or
// was removed. A failure loses nothing: the weekly check comes anyway.
func (s *Session) onPicture(client *whatsmeow.Client, e *events.Picture) bool {
	if !wa.IsConversation(e.JID) {
		return true
	}
	ctx, cancel := context.WithTimeout(context.Background(), dbTimeout)
	defer cancel()
	chat, err := wa.CanonicalChat(ctx, client.Store.LIDs, e.JID, types.EmptyJID)
	if err == nil {
		err = s.deps.db.RecheckAvatar(ctx, s.id, chat.JID)
	}
	if err != nil {
		s.log.Warn("could not mark a photo to fetch again", "error", err)
	}
	return true
}

// saveReaction follows the rules of a received message: saved first,
// acknowledged after.
func (s *Session) saveReaction(ctx context.Context, reaction db.Reaction) bool {
	if err := s.deps.db.SaveReaction(ctx, s.id, reaction); err != nil {
		if db.IsPermanent(err) {
			s.log.Error("a reaction cannot be stored and was skipped", "error", err)
			return true
		}
		s.log.Error("could not save a reaction; it will be redelivered", "error", err)
		return false
	}
	return true
}

func (s *Session) onReceipt(e *events.Receipt) bool {
	if e.IsFromMe {
		s.ownDeviceSeen(e.Sender, e.Timestamp)
		return true
	}
	var status string
	switch e.Type {
	case types.ReceiptTypeDelivered:
		status = db.OutboxDelivered
	case types.ReceiptTypeRead, types.ReceiptTypePlayed:
		status = db.OutboxRead
	default:
		return true
	}
	ctx, cancel := context.WithTimeout(context.Background(), dbTimeout)
	defer cancel()
	if err := s.deps.db.ApplyReceipt(ctx, s.id, e.MessageIDs, status, e.Timestamp); err != nil && !db.IsPermanent(err) {
		s.log.Error("could not apply a receipt; it will be redelivered", "error", err)
		return false
	}
	return true
}

// ownDeviceSeen notes activity of the main phone: device 0 of our own account.
func (s *Session) ownDeviceSeen(sender types.JID, at time.Time) {
	if sender.Device != 0 || at.UnixNano() <= s.phoneSeen.Load() {
		return
	}
	s.phoneSeen.Store(at.UnixNano())
	stored := s.phoneStored.Load()
	if at.UnixNano()-stored < int64(phoneTouchEvery) || !s.phoneStored.CompareAndSwap(stored, at.UnixNano()) {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), dbTimeout)
	defer cancel()
	if err := s.deps.db.TouchPhone(ctx, s.id, at); err != nil {
		s.phoneStored.Store(stored)
		s.log.Error("could not save the phone activity", "error", err)
	}
}

// onTimelock handles WhatsApp announcing that first contacts are restricted, or
// free again.
func (s *Session) onTimelock(e *events.NotifyAccountReachoutTimelock) bool {
	ctx, cancel := context.WithTimeout(context.Background(), dbTimeout)
	defer cancel()
	var err error
	if e.IsActive {
		until := e.TimeEnforcementEnds.Time
		if !until.After(time.Now()) {
			until = time.Now().Add(s.deps.cfg.OutreachPause)
		}
		err = s.deps.db.PauseOutreach(ctx, s.id, until, "reachout_timelock", 0)
	} else {
		err = s.deps.db.ResumeOutreach(ctx, s.id)
	}
	if err != nil {
		s.log.Error("could not save the outreach restriction", "error", err)
		return false
	}
	return true
}

// fetchGroupName runs in the background: a lookup inside the event handler would
// wait for an answer that the same handler queue has to deliver.
func (s *Session) fetchGroupName(client *whatsmeow.Client, jid types.JID) {
	if _, done := s.groupNames.LoadOrStore(jid, true); done {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		info, err := client.GetGroupInfo(ctx, jid)
		if err == nil {
			err = s.deps.db.SetChatName(ctx, s.id, jid.String(), info.Name)
		}
		if err != nil {
			s.groupNames.Delete(jid) // the next message tries again
			s.log.Warn("could not fetch a group name", "error", err)
		}
	}()
}

// onHistory learns who already talks to this number. Only dates and names are
// kept: without them, answering an old contact would look like a first contact.
func (s *Session) onHistory(client *whatsmeow.Client, e *events.HistorySync) bool {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	var chats []db.KnownChat
	for _, conversation := range e.Data.GetConversations() {
		jid, err := types.ParseJID(conversation.GetID())
		if err != nil || !wa.IsConversation(jid) {
			continue
		}
		alt, _ := types.ParseJID(conversation.GetLidJID())
		if jid.Server == types.HiddenUserServer {
			alt, _ = types.ParseJID(conversation.GetPnJID())
		}
		chat, err := wa.CanonicalChat(ctx, client.Store.LIDs, jid, alt)
		if err != nil {
			s.log.Error("could not identify a chat from the history", "error", err)
			continue
		}
		chat.Name = conversation.GetName()

		var messages []*waWeb.WebMessageInfo
		for _, item := range conversation.GetMessages() {
			messages = append(messages, item.GetMessage())
		}
		known := db.KnownChat{Chat: chat}
		known.LastMessageAt, known.LastInboundAt = lastActivity(messages)
		if !known.LastMessageAt.IsZero() {
			chats = append(chats, known)
		}
	}
	if len(chats) == 0 {
		return true
	}
	if err := s.deps.db.SeedChats(ctx, s.id, chats); err != nil {
		s.log.Error("could not save the chats from the history", "error", err)
		return true
	}
	s.log.Info("learned existing chats from the history", "count", len(chats))
	return true
}

// lastActivity returns the newest message and the newest one somebody else
// wrote. Notices such as "messages are encrypted" have no content and are not
// from anybody.
func lastActivity(messages []*waWeb.WebMessageInfo) (last, inbound time.Time) {
	for _, message := range messages {
		if _, _, ok := wa.Extract(message.GetMessage()); !ok {
			continue
		}
		at := time.Unix(int64(message.GetMessageTimestamp()), 0)
		if at.After(last) {
			last = at
		}
		if !message.GetKey().GetFromMe() && at.After(inbound) {
			inbound = at
		}
	}
	return last, inbound
}
