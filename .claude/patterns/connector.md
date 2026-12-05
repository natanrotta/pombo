# The WhatsApp connector (`apps/connector`, Go) — Authority

> How the connector is written and what must stay true. What its code does is in the code; how to
> run it is in `apps/connector/README.md`. Where API files live is in `backend-modules.md`.

## 1. Two services, one contract

| | Connector (Go, whatsmeow) | API (Node) |
|---|---|---|
| Owns | the sockets, the session keys, the sending and its pace | who may do what: REST, MCP, dashboard, webhooks |
| Writes | device status and history, events, chats (with who waits in them), messages, send results | accounts, tokens, device settings, new sends (a PENDING `message`), webhook deliveries; the row of a chat it sends to or starts (`openWhatsAppChat`), and its soft delete |
| Deploy | rare, and only when asked | any time: it touches no socket |

**Postgres is the contract.** The API asks for a send by inserting a `message` that is `PENDING`,
with what to send in `outgoing` (JSON: the `type` and the `OutgoingContent` fields, read by
`outbox.Outgoing`); the connector claims it, sends it and writes on that same row what happened. The internal HTTP API exists only for what needs
the live connection and an answer now (pair, pause, unlink, resolve a number, groups, read
receipts, media). Something that must survive a restart goes in the database, not in a call.

**Only unofficial devices exist for the connector.** The session is in `device_whatsapp`, which only
a device of type `WHATSAPP` has, so every query about a device goes through it (`device` itself has
only the `identifier`, the account and the name). An official device is the same as a missing one.
Its sends are rows of the same `message` table, settled by the API in the request that made them:
the claim joins `device_whatsapp`, and every sweep of the queue (`EndSend`, `RecoverInterrupted`,
`ExpireStale`) is limited to the devices that are in it. The one exception is `convert-content`, which starts no session: it also converts
what official devices had stored encrypted.

- The tables belong to Prisma. The connector never creates or alters one: change `schema.prisma`,
  create the migration, then the SQL in `internal/db`. whatsmeow keeps its own tables in the
  `whatsmeow` schema.
- The API is deployed first (it applies the migrations), and the running connector must keep
  working on the new schema. So a change is additive; what the old connector uses is removed in a
  later version.
- The rebuild was the exception: it starts from empty databases, and its connector and API only work with each other
  ("D) The rebuild: start on empty databases", in `infra/RUNBOOK.md`). The additive rule applies again since then.
- The internal API is additive too: an API can run next to an older connector.

## 2. Rules for the session (the reason this service exists)

1. **One owner.** A Postgres advisory lock is taken before any socket opens. Losing it ends the
   process: two owners of the same keys corrupt the session. So the connector needs a **direct**
   connection to Postgres, never a pooler in transaction mode. At boot it waits up to 40 s for the
   lock, so a replacement survives an old process whose connection the server still holds.
2. **The supervisor decides every reconnection.** whatsmeow's own reconnection stays off. A new
   kind of disconnect is a case in `policy.Classify`, with a test. The default for something
   unknown is a limited number of attempts, spread over minutes, then a person. Server errors
   (500 and 503) on login, and the 503 stream error, come from whatsmeow as a plain drop, which is
   retried forever. A refused handshake has its own rule
   (`policy.ClassifyDial`). "Restart now" (515) is obeyed at once only while pairing; at any other
   time it is one more unknown disconnect.
3. **Never reconnect when that is the mistake:** replaced (440), logged out, banned, or an outdated
   client. A temporary ban is waited out, and a manual connect is refused until it ends.
4. **Only a person starts a pairing.** A restart or a missing key never does.
5. **Pausing keeps the keys.** Only an unlink, or WhatsApp itself, erases them. A shutdown never
   logs out.
6. **A backoff resets only after a stable period**, never just because it connected. The storm
   breaker also survives a restart (it reads the last 32 connections kept in
   `device_whatsapp.recent_connections`), so a
   process that keeps restarting does not become a loop of logins. A manual connect clears it.
7. **No connection without the database.** If something received cannot be saved, the session
   reconnects, so that WhatsApp sends it again, but only after the database answers.
8. **Order.** At boot: the lock, the sessions, then the internal API. On shutdown: the sessions and
   the sends, then the API.
9. **Session state changes in one goroutine** (the actor in `internal/session`). Other code asks it
   to act. A callback of an old client must not change the state of the new one.

## 3. Rules for messages

1. **Received: save first, acknowledge later.** The message, its chat and its event are one
   transaction, and WhatsApp gets the ack only after the commit. If the save fails, WhatsApp sends
   it again; a repeated delivery changes nothing. The exception is what Postgres will always refuse
   (`db.IsPermanent`): it is logged and skipped, or it would reconnect forever.
2. **The event `seq` has no gaps and follows the commit order.** `db.AppendEvent` is the LAST
   statement of a transaction: it locks the device's stream until the commit. The connector appends
   what happens on WhatsApp. The API appends only its own events (the chats that wait, from
   `replies`), through `core/database/append-device-event.ts`, which follows the same rules: change
   both together. Right after the event, it calls `pg_notify('device_events', <device id>)`:
   Postgres delivers it on the commit, so the API wakes up only for an event it can read. It only
   saves time: the table says what happened.
3. **Sent: the queued row is the message, and it gets its id before the socket.** A send exists
   in its chat since the API accepted it (`PENDING`, with a preview as `content` and no `raw`), so
   one that waits or fails is seen too: `FAILED` keeps why in `error_reason`. It is claimed in the
   order of its chat (`ClaimNext`: `SENDING`, with its `wa_message_id`, so a late receipt can still
   settle it). When WhatsApp takes it, `fillOwn` writes on that row what was really sent (`content`,
   `raw`, the sender, the time, the chat WhatsApp answered for). The answer of the send
   (`CompleteSend`, by the row's id) and its echo (`SaveMessage`, by the WhatsApp id) both call it,
   in either order: the first one fills the row, tells the chat (`trackChat`) and appends the one
   `message.sent`; the second finds `raw` filled and changes nothing. An echo with no row to fill is
   inserted only when the device has no message of ours with that id (typed on the phone:
   `source = 'phone'`); no unique index says so, so the writers look first. A row that was deleted
   for everyone, or that only carries a reaction or a revoke, is never filled.
   `message.status` mirrors how far each message of ours got,
   the ones typed on the phone included, and it only moves forward. A receipt that arrives before a message typed on the phone is saved
   has nothing to update, so that message can stay at "sent". `delivered_at` and `read_at` are when
   the person got it and read it, and are set once; READ also fills `delivered_at`. Only a send of
   Pingo's (`source` is not `phone`) gets the event `message.status`, whose `outboxId` is the id
   of the message. (If the receipt
   came before the message was saved, they are when the receipt was applied.) A "played" receipt
   counts as READ. In a received message, `read_at` is when we marked it as read.
4. **When in doubt, do not send again.** An error after the message may have left is `UNCERTAIN`:
   only a receipt moves it (or its echo, which fills it). Its reason is in its event only: the row
   keeps an error just when it is `FAILED`. A row left `SENDING` by a process that died is
   `UNCERTAIN` at the next boot (`RecoverInterrupted`), never sent again. Classify a new error in `internal/outbox/classify.go`, with
   a test. The fallback is always ambiguous.
5. **An `UNCERTAIN` or `FAILED` message does not hold its chat**: the next ones go out.
6. **The pace belongs here** (gap, per-minute ceiling, one send at a time per number). A delay set
   when a message is queued would release a burst after a reconnection.
7. **Content is stored in clear, as JSON text.** `content` and `raw` are never `jsonb`: it refuses
   `\u0000`, and a message that Postgres refuses is skipped and acknowledged (rule 1), so it is lost.
   Only `wa.EncodeRaw` and `wa.DecodeRaw` know the format of `raw`: protojson when nothing is lost,
   or else `pb:` and the exact bytes in base64. Never change it in a way that cannot read the old
   one. `internal/crypt` is only for `convert-content`, and nothing new is sealed here.
8. **The newest message of each chat is copied to `chat.last_message`, and the unread ones are
   counted in `chat.unread_count`**, for the list of chats. Only the trigger `message_sync_chat` (in
   the API's migrations) writes both, in the transaction that saves, updates, moves or deletes the
   message: never write them from Go or from the API. A new way to change `content_type`,
   `occurred_at` or another column it reads goes in the trigger too. That is the only trigger that
   follows a message. Who waits (`chat.waiting_since`, `chat.answered_at`) and bringing back a
   deleted chat are written by whoever inserts the message, right after it and only when the row is
   new, or when a send of ours is filled (`fillOwn`): `db.trackChat` here (`SaveMessage`,
   `CompleteSend`, `SaveHistory`), and
   `core/database/chat-activity.ts` in the API, with the same statement: change both together.
9. **A reaction is not a message of the chat, and it is a row of `message`.** `content_type` is
   `reaction`, `content` is `{"reaction":{"emoji"}}` (empty for a removal), `wa_message_id` is the
   reaction's own id (`e.Info.ID`), and `target_wa_message_id` is WhatsApp's id of the message it
   reacts to, so it may come before that message (`reply_to_message_id` is set when it is stored).
   Nothing is replaced or deleted: a redelivery is the same `(chat_id, wa_message_id)` and stores
   nothing, and what a message shows is the newest row of each person (`occurred_at`, then
   `created_at`, then `id`), so an older reaction that arrives late changes nothing and, on the same
   second (WhatsApp counts in seconds), the last to arrive is the one shown. Who reacted is the
   direction of the row for ours and, in a private chat, for theirs; in a group it is
   `sender_jid`, the member's canonical JID (`wa.CanonicalChat`: the LID when known; a member first
   seen by phone with no known LID counts as a second person once it is known). One that Pingo
   sends counts only once WhatsApp took it (status not PENDING, SENDING, FAILED or UNCERTAIN):
   `db.CompleteReaction` settles its row. It is saved like a received message (with its chat,
   acknowledged after the commit), moves the chat up as a message did, but never becomes its
   preview nor counts as unread: every read of `message` leaves these rows out. Only a change of
   the emoji people see adds the event `message.reaction` (`tellReactionChange`: not a redelivery,
   nor the removal of a reaction nobody saw). A chat that changes its JID or merges takes its
   reactions along, as rows of `message`. `db.SaveReaction` / `shownReaction` and the API's
   `saveMessageReaction` / `shownReaction` follow the same rules: change both together.
10. **A chat is its `id`.** `message.chat_id` and the events point to it; the JID is only how
   WhatsApp finds it, unique per device. `account_id` comes from `device`, when the chat is saved. A
   device that is gone gives no row there (`db.ErrNotFound`), which is ignored and is not the same
   as a message that is already stored. A message is unique by `(chat_id, wa_message_id)`, and
   `reply_to_message_id` is looked up with that key when it is saved: null if that one is not stored.
   `message.created_at` is the clock when the row is inserted (`clock_timestamp()`, in `insertMessage`),
   with the chat locked, never the start of the transaction: the API's `replies` compares it with when
   a chat was announced or dismissed (`core/database/stored-at.ts` there: change both together).
   The API also creates a chat (a group too: a queued send needs its `chat_id`), by the same key,
   when it queues a send to it or a person starts it ("Nova conversa", `core/database/open-whatsapp-chat.ts`): the inbox shows it before the
   connector sends; `upsertChat` completes the row. A chat deleted in the dashboard
   (`chat.deleted_at`) keeps its row: every lookup here still finds it, and a new message brings it
   back (`trackChat`, not for a history import). Lists leave it out.
11. **A person has one chat.** When WhatsApp reveals the LID of a chat saved under the phone, the
    chat changes its JID and **keeps its id**. If the LID already has a chat, the messages move to
    it with their ids (one that both have is kept once), and only then the other chat is deleted:
    deleting it first would delete its messages. Both chats are locked before that, in the order of
    their ids. The sends that wait are messages of the chat, so they follow it, and the claim reads
    the JID of the chat they are in. The chat that stays takes the last answer of the two
    and waits since the first message after it (`mergeChats`, after the messages moved), and keeps
    what the API's `replies` had announced, reserved or dismissed in either. The photo of the chat
    that goes away is not carried over: the API fetches it again.
12. **Bad timing must not become a reconnection.** A failed save makes the session reconnect. The
    trigger locks the chat after the message (when marking as read too), and the saves do the
    opposite. So `db.inTx` retries a deadlock, and also a chat whose new JID was taken meanwhile
    (what runs inside it must be safe to repeat). Whoever locks several chats takes them in the
    order of their ids (`mergePhoneChat`, the API's `replies`). `SeedChats` writes many in one
    transaction: it first locks the ones that exist in that order, and writes the new ones in the
    order of their JIDs.

13. **Only the author changes a message.** An edit or a delete for everyone (`wa.ChangeOf`) is
    saved like a received message, with the event `message.updated` (its `messageType` is what
    the message was). `session.changeTarget` decides what it may touch: our phone changes ours,
    and in a group, as admin, deletes anybody's; anyone else changes only what they wrote, and
    in a group only a message whose `sender_jid` is theirs (by LID or phone). Only a text or a
    caption is edited. A delete keeps the row, without its content or its file. An edit replaces
    the text in Go (never with `jsonb_set`: rule 7), and an older edit that arrives late changes
    nothing. Accepted limits: a change of a message that is not stored (yet) is acknowledged and
    lost; a delete by another group admin is not applied (it cannot be told from a forgery); an
    edit does not rewrite `raw`.
14. **What Pingo does not show still arrives.** Anything `wa.Extract` does not know is a message
    of type `unsupported`, with the name of what it was (`poll`, `live_location`, `event`, …).
15. **The photos are paced too.** `POST /v1/sessions/{id}/avatar` waits its turn, one every 3 s
    per number, and fetches the file only from WhatsApp's own servers. When WhatsApp says a photo
    changed (`events.Picture`), the chat's `avatar_checked_at` is cleared, and the API's media
    loop takes it first. The device's own profile (`GET /v1/sessions/{id}/me`: number, push
    or business name, about) and photo (`GET /v1/sessions/{id}/me/avatar`, the same pace) are read
    by the API's device-profile loop.
16. **What the outbox sends:** a text, a file (image, video, audio, document; a sticker only as
    WebP, a GIF only as MP4, by the bytes), a location, 1–10 contacts (the vCards are written
    here), a reaction, and a delete for everyone. Only a text shows "typing…". A delete for
    everyone is only of our own messages, not deleted yet, in the chat the row is addressed to.
    It goes through the outbox, paced like any send, and is recorded as when our phone deletes
    one (rule 13), with `message.updated`, in the transaction that completes the send. When it is
    uncertain nothing is deleted here, as with an uncertain reaction. A reaction and a delete are
    queued as a row of `message` too (`content_type` `reaction` or `revoke`), which only carries
    the send: completing it moves that row to `SERVER_ACK`, with no `message.sent`, and nothing
    lists it as a message.

17. **The history is stored only when asked for.** A device created with `sync_history` pairs
    asking the phone for the full history of the last 90 days (`session.fullSyncPayload`, this
    client's copy of the props only), and a "sync now" asks for the older messages of a chat
    (`POST /v1/sessions/{id}/history`, an ON_DEMAND answer). Then `onHistory` stores the messages
    with the parsing of live ones (`rowOf`), through `db.SaveHistory`: a received one is already
    read, no event is appended (no webhook), and the dashboard hears once per chat
    (`pingo.history_import`). Otherwise the history only seeds the chats. The pairing import
    keeps the phone's percent in `device_whatsapp.history_progress` and tells it live
    (`history_sync.progress`, whose id is the device's); 100 closes it (`sync_history` off), as do
    a cancel and a "sync now" from the API, and a closed one never reopens. The API drives a
    "sync now" in memory.

## 4. Security

- Never log a phone, a JID, a name, message content, a QR, a pairing code, a key or a token. Log the
  device id, the status, the reason and WhatsApp's code. whatsmeow's own logger can print them, so
  it stays behind our filter.
- The internal API is never published, and every route but `/healthz` needs `CONNECTOR_TOKEN`. It
  has no accounts: the API checks the tenant before each call.
- A URL from a customer or an agent is fetched only by `internal/outbox/fetch.go`. It checks the
  resolved address at the moment of the connection and limits size and time (`SEC-C6`).
- A decoding error can quote the message: never log or return the original one.
- whatsmeow's keys and the messages are **not** encrypted by the app. Whoever reads the `whatsmeow` schema controls
  every paired number: treat the database and its backups as that secret.

## 5. Code

- Standard library first. A new dependency needs a reason.
- `gofmt`, `go vet` and `go mod tidy -diff` are clean; CI checks them.
- Packages: `policy` (pure decisions, no I/O), `session` (the actor), `outbox` (sending), `db` (all
  the SQL), `wa` (whatsmeow types into ours), `crypt`, `config`, `httpapi`. `policy`, `wa` and
  `crypt` import no other package of the connector.
- Times are UTC. SQL is always parametrized.
- Wrap errors with what was being done (`fmt.Errorf("claim: %w", err)`), and compare them with
  `errors.Is` / `errors.As`.
- Exported names have a comment, in English, about what the signature cannot say. The comment rules
  are the ones in `backend-modules.md` §10.

## 6. Tests

A decision (reconnection, send error, pace, parsing) has a table test, without network. What depends
on locks, order or transactions runs on a real Postgres:

```bash
cd apps/connector
CONNECTOR_TEST_DATABASE_URL='postgresql://…' go test -race -count=1 -p 1 ./...
```

Use a **disposable** database with the Prisma migrations applied: the tests write to it. Without the
variable they are skipped. `-p 1` because the packages share that database and its one lock.
A test never connects to WhatsApp.

## 7. Updating whatsmeow

It is pinned to an exact version. WhatsApp changes without notice, and an old client ends up refused
(`CLIENT_OUTDATED`: the pairing is kept, and the number waits for an update).

1. Read the changes since the pinned version, above all `store`, `send`, `receipt` and the events.
   Its tables migrate by themselves and **never go back**: take a backup first.
2. Update it, then run the whole suite (§6) and the smoke-test.
3. Try it on a spare number for at least a day (connect, drop the network, restart, send, receive)
   before it reaches the important ones.
