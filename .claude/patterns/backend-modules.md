# Backend Structure — Where Every File Goes (Authority)

> The single source of truth for **where** a file lives in `apps/api/src` and what it
> may import. `backend.md` owns **how** code is written (lifecycle, patterns). When
> the two seem to disagree on a path, this doc wins. No test checks this structure:
> `.claude/hooks/post-edit-backend.sh` hints at edit time, the reviewers decide (R30).
> The module is the top-level unit and the layer is a folder inside it. The old
> layer-first shape (`src/domain`, `src/application`, `src/infrastructure`, `src/tests`
> and their aliases) is gone.

## 1. Top level

```
apps/api/
  prisma/          schema.prisma, migrations/, seed.ts, check-local-database.ts
  src/
    main.ts        bootstrap only: error reporter → shutdown plan → background loops → listen
    modules/       what Pingo does: one module per area, all at the same level
    core/          what makes the app run: the chassis, no business rule
    shared/        what everyone uses and nobody owns: the pure kernel
    test/          cross-module test kit: mocks/, factories/, setup-env.ts
    generated/     Prisma client (build artifact, gitignored)
```

Import aliases: `@modules/*`, `@core/*`, `@shared/*`, `@test/*`, `@generated/*`.
`@generated` points where `generator.output` in `schema.prisma` says. Don't move it.

Four questions decide where a file lives, in this order:

1. Is it a rule or data of the product? → `modules/<owner>/`
2. Does it talk to something that runs outside Pingo? → an adapter behind a port (§4)
3. Is it what wires and boots the app (HTTP, DI, database, config, logging)? → `core/`
4. Would it make sense pasted into any other system, unchanged? → `shared/`

## 2. The module

### 2.1 The request flow

A request always crosses the same folders, in the same order. Whoever understands
this path understands every module:

```
HTTP
 │  infrastructure/route         mounts the route: auth, DTO validation
 │  infrastructure/controller    reads the request, calls ONE use case, returns the envelope
 ▼
 │  application/dto              input and output shape (Zod)
 │  application/use-case         the operation: rules, step order, side effects
 ▼
 │  domain/entity                the data and its invariants
 │  domain/repository, provider  the ports: what the operation needs from outside
 ▼
 │  infrastructure/repository    database (Prisma)
 │  infrastructure/provider      the module's own adapters (connector, webhook HTTP)
 │  core/provider                the generic adapters (Redis, S3, mail...)
```

Arrows only point down. A use case never sees an adapter: it depends on a port, and
the implementation is injected by token. A timer enters the same path through
`infrastructure/job`, in place of route + controller. WhatsApp events do not enter here:
the connector (`apps/connector`, see `connector.md`) writes them to Postgres, and the API
reads them.

### 2.2 Core: the folders of the flow

```
modules/<module>/
  <module>.module.ts            registers the module's classes (the container calls it)
  domain/
    entity/                     state and invariants
    repository/                 repository ports
  application/
    use-case/<feature>/         one operation per file, grouped by feature (+ an index.ts barrel)
    dto/                        input and output
  infrastructure/
    route/
    controller/
    repository/                 Prisma, and the cache decorators over it
  test/                         factories, in-memory and fake implementations
```

A folder the module has no file for doesn't exist: `user` has no `application/` (its
use cases live in `auth`), and `public-api` has no `domain/` and no `*.module.ts` (it
reuses the use cases of `messaging` and `devices`). The reference module is `devices`.

### 2.3 Optional folders: closed list, each with its trigger

| Folder | Exists only when... |
|---|---|
| `domain/value-object/` | there is a vocabulary or a pure rule with no identity (`device-status`, `wa-jid`) |
| `domain/provider/` | the module owns a port that is not a repository (the WhatsApp gateway, the webhook sender) |
| `application/service/` | logic shared by use cases, or a builder/template they call (flat); also a channel module's implementation of the `conversations` channel port, which only adapts its own use cases |
| `infrastructure/provider/` | the module implements one of its own ports |
| `infrastructure/middleware/` | the module owns an HTTP guard no other module uses (`public-api`, `auth` for the local-only routes, `webhooks` for the limit of its test sends, and `whatsapp-official` for the limit of the manual template sync). One that two modules use goes to `core/http/middlewares` (the signed body of Meta's webhooks and the limit of Meta's token checks) |
| `infrastructure/job/` | the module has periodic work: the loop that `core/service/background/background-jobs.ts` starts |
| `infrastructure/health/` | the module reports to `GET /api/health` |
| `constant/` | there is a fixed value with a business name |
| `util/` | there is a pure function with a business name (no module has one yet) |

When one of these folders exists, it has exactly this name. Type folders are singular
and flat: only `use-case/` groups its files, by feature. A new kind of folder is an
architectural decision: add its row here in the same change.

### 2.4 Where each thing goes

| What it is | Where it lives |
|---|---|
| A call to an external service | an adapter behind a port (§4) |
| A library that runs inside the process (hash, JWT, log) | `core/` |
| HTTP input or output shape | the Zod schema in `application/dto`; a wire shape the web reads also goes in `@pingo/shared-types` |
| The shape of business data | inside the `.entity.ts` |
| A port another layer implements | `domain/repository` or `domain/provider`; `shared/provider` when any module may use it |
| A status or type union that goes on the wire | an `as const` array in `@pingo/shared-types`, re-exported by `domain/value-object` |
| A type used by one file | in that file |
| A pure function with no business name | `shared/util` |
| A pure function with a business name | the owning module's `util/`, or `domain/value-object` when it is a rule |
| A function that needs DI or does I/O | not a util: it's an `application/service` or an adapter |
| A fixed value | the owning module's `constant/`, or `shared/constant` if it has no domain |

### 2.5 Folder, suffix, content

| Folder | Accepted suffix | Rule |
|---|---|---|
| module root | `<module>.module.ts` | the only loose file |
| `domain/entity` | `.entity.ts` | class with state and getters |
| `domain/value-object` | named by purpose | union, constant or pure rule; no DI, no I/O |
| `domain/repository` | `-repository.interface.ts` | only `interface` and `type`; no Prisma import |
| `domain/provider` | `.interface.ts` | only `interface` and `type` |
| `application/use-case/<feature>` | `.use-case.ts` + `index.ts` | one class with `execute()` per file; a helper two use cases share may sit next to them |
| `application/service` | `.builder.ts`, `.generator.ts`, `.template.ts`, `.service.ts` | |
| `application/dto` | `.dto.ts` | |
| `infrastructure/route` | `.routes.ts` | |
| `infrastructure/controller` | `.controller.ts` | thin: resolves the use case, returns the envelope |
| `infrastructure/repository` | `prisma-<x>.repository.ts`, `cached-<x>.repository.ts`, `.transaction.ts` | one repository per aggregate (`auth` and `user` still use the older `-repository.ts` ending) |
| `infrastructure/provider` | named by what it adapts (`connector-whatsapp.gateway.ts`) | implements a port of this module |
| `infrastructure/middleware` | `.middleware.ts` | |
| `infrastructure/job` | `.job.ts` | |
| `infrastructure/health` | `-health.ts` | |
| `test` | `.factory.ts`, `in-memory-<x>.repository.ts`, `fake-<x>.ts` | |

Every `.spec.ts` sits next to the file it tests. A spec with no sibling guards
something wider than one file: `core/config/env-example.spec.ts` (env templates against
the schema) and `core/http/routes/route-mount.spec.ts` (`B-C14`).

### 2.6 One kind of module

Every area is a module at the top of `modules/`, with the same skeleton. There are no
submodules: "belongs to the device" is an import (messaging imports devices), never a
folder inside another module. Two rules decide the cut:

- **Its own aggregate and use cases** → its own module (`devices`, `messaging`, `webhooks`).
- **More use cases on the same aggregate, or the same table and transaction** → it goes
  inside the owner (the Signal keys live in `devices`, the API token in `account`).

The container (`core/container/index.ts`) calls every `register<Module>Module`; a module
never registers another one.

## 3. Names

Existing module names are kept as they are (`devices` and `webhooks` are plural). Inside
a module, every type folder is singular (`entity`, `use-case`, `route`, `controller`).
Files are kebab-case, and the suffix says what the file is (§2.5). `core/http` and
`src/test` keep their plural folders (`middlewares/`, `helpers/`, `routes/`, `types/`,
`mocks/`, `factories/`). Renaming folders is never part of a feature.

API URLs are a public contract of the web and of the integrators on `/api/v1`: the
folder or file name never changes the path it serves.

## 4. What runs outside Pingo

There is no separate folder for external services. An adapter lives in one of two
places, and the port always lives with whoever needs it:

| Kind | Port | Adapter |
|---|---|---|
| Generic: any module may use it | `shared/provider/<x>.interface.ts` | `core/provider/<kind>/` |
| Product-specific: one module owns the conversation | `modules/<m>/domain/provider/` | `modules/<m>/infrastructure/provider/` |

| Service | Adapter | Port owned by |
|---|---|---|
| WhatsApp, through the connector's internal HTTP API | `modules/devices/infrastructure/provider/` | `devices` |
| MCP (`@modelcontextprotocol/server`), which serves agents | `modules/public-api/infrastructure/provider/` | no port: it is an entry point, like Express |
| The cipher of the stored secrets (`node:crypto`) | `core/provider/cipher/` | `shared` |
| Meta's Cloud API (HTTP) | `modules/whatsapp-official/infrastructure/provider/` | `whatsapp-official` |
| Meta's API for Instagram (graph.facebook.com) | `modules/instagram/infrastructure/provider/` | `instagram` |
| Postgres `LISTEN` (`pg`), which Prisma cannot do | `modules/events/infrastructure/provider/` | `events` |
| The customer's webhook URLs (HTTP) | `modules/webhooks/infrastructure/provider/` | `webhooks` |
| Redis: cache (and the rate-limit store, in `core/http/middlewares`) | `core/provider/cache/` | `shared` |
| S3 | `core/provider/storage/` | `shared` |
| E-mail: Resend, plus a console stand-in | `core/provider/mail/` | `shared` |
| GitHub Actions: CI runs | `core/provider/ci/` | `shared` |
| node_exporter: host metrics | `core/provider/metrics/` | `shared` |
| Bugsnag | `core/service/error-reporter/` (a facade; a module reaches it through the port `IErrorReporter`, implemented there by `facade-error-reporter.ts`, for a failure it handles itself) | `core`; the port is `shared`'s |

**An SDK is imported only in its adapter.** The existing exceptions are in §11.
**The API never talks to WhatsApp.** Only `apps/connector` does. The API calls it through
`IWhatsAppGateway` for what needs the live connection (pair, pause, unlink, resolve a
number, download a file). Everything else is a row in Postgres (`connector.md`).

**Not an external service:** a library that runs inside the process (bcrypt,
jsonwebtoken, pino). It belongs to the chassis. Prisma isn't one either: the
database is Pingo's own, and the repository is the module's own infrastructure.

## 5. `core/`: the chassis

```
core/
  config/        env.ts (dotenv + parse, the only reader of process.env) over
                 schema/<concern>.schema.ts (Zod, one file per concern)
  container/     DI: tokens.ts, index.ts (composition root)
  database/      prisma/ (client, error mapper, database status) and the local-database
                 guard used by the seed and by `db:prepare`
  http/          app.ts, logger.ts, routes/ (aggregator), middlewares/, helpers/, types/
  provider/      implementations of the generic ports (cache, storage, mail, jwt,
                 hash, cipher, logger, ci, metrics)
  service/       process-level glue: error-reporter/, lifecycle/ (graceful shutdown),
                 background/ (starts the loops of the modules, and the daily tasks)
```

**Composition roots** — the only files allowed to import modules freely:
`core/container/index.ts`, `core/http/routes/index.ts`, `core/http/app.ts`,
`core/service/background/{background-jobs,daily,interrupted-sends}.ts` and each module's `<module>.module.ts`.

**DI: always register with an explicit token.** The dev runtime (`tsx`/esbuild) does
not emit `design:paramtypes`, so a constructor parameter typed only by its class,
with no `@inject(...)`, resolves to `undefined` at runtime. The production `tsc` build
does emit it, which makes the bug dev-only and easy to miss, and unit specs build
dependencies by hand so they never catch it. Every injectable consumed by another class
gets a token in `core/container/tokens.ts`, a registration in its `<module>.module.ts`
(generic providers and config values: `core/container/index.ts`), and
`@inject(DI_TOKENS.X)` at the call site. Never `resolve("String")`. The one class token
in use is a cache decorator injecting the Prisma repository it wraps
(`@inject(PrismaDevicesRepository)`).

**Registration order.** The container registers the modules first and the generic
providers after. A factory that needs one of those providers must resolve it lazily
(`instanceCachingFactory`), never at registration time. A class that keeps state in
memory must be a singleton. Everything else a controller resolves stays per request.

## 6. `shared/`: the pure kernel

```
shared/
  constant/    defaults, image-upload
  dto/         common.dto.ts (the uuid param every module shares)
  error/       AppError hierarchy; error-codes re-exports the catalogue of @pingo/shared-types
  i18n/        index, zod-error-map, locales/{pt-BR,en,es}
  provider/    generic ports (cache, storage, mail, hash, jwt, logger, error reporter, cipher...)
  util/        domain-free helpers, named by purpose (with-cache, ssrf-guard, safe-s3-delete, retry-later...)
```

No product state and no module import. Membership test: would the file make sense pasted
into an e-commerce app? If its name mentions a product concept (`device`, `outbox`,
`webhook`, `api-token`), it belongs to the owning module.

## 7. The dependency law

```
inside a module:  infrastructure -> application -> domain
across modules:   only the other module's domain/ and application/; never infrastructure/
module       ->  shared; from core only tokens (any layer) and, in infrastructure/, the
                 Prisma client, the error mapper, HTTP middlewares and helpers, and config
core         ->  shared; modules only from the composition roots (§5)
shared       ->  nobody
any layer    ->  @pingo/shared-types (type-only in domain/, except re-exporting its value arrays)
the module graph has no cycle
```

Today's graph is `account → devices`, `alerts → devices`, `auth → user`, `conversations → devices`, `events → conversations,
devices`, `messaging → conversations, devices`, `webhooks → conversations, devices, events`, `replies → conversations, devices`, `whatsapp-official → conversations, devices`,
`instagram → conversations, devices`, and
`public-api → account, conversations, devices, events, instagram, messaging, replies, whatsapp-official`.
`messaging`, `whatsapp-official` and `instagram` never import each other: the ways to send have nothing in common. Keep it
acyclic. When the arrow would have to point back:

- **To react to something that happened on WhatsApp**, read the device's event log
  (`IDeviceEventsRepository`) and keep your own cursor, as `webhooks` does. It survives a
  restart, which an in-process event would not.
- **To read something another module owns**, inject a function through a token.

The day a `shared/` file needs to import a module, that's proof it was never shared.

## 8. AI

There is no AI module yet. The first AI feature builds the foundation with `/ai-backend`:
the LLM port, its adapter, usage logging. It follows this doc like any other area: the
port in `shared/provider/`, the adapter in `core/provider/llm/`, the feature in its own
module, and its prompt next to the use case that calls it. The `openai` and
`@langchain/*` packages are in `package.json` but nothing in `src/` imports them.

## 9. The modules

Pingo is a multi-tenant WhatsApp gateway: an `account` connects WhatsApp numbers
(`device`) through the connector and gives agents and integrations access to them: the
dashboard, the public token API, MCP and signed outbound webhooks.

| Module | Owns | Prisma models |
|---|---|---|
| `account` | the tenant's API tokens: named, hashed at rest, each with its scopes, its one device (a token made by the dashboard; the device must be the account's), its recipient rule (`anyone`, or `known`: only who already wrote to the device, enforced on send, reactions, read receipts and delete for everyone) and an optional list of allowed recipients. | `account`, `api_token` |
| `contacts` | the people of the account and their tags, the same in every channel and device (the chat is not linked to them yet). A contact has a name, an e-mail (lower case, one live contact per e-mail and account: the partial unique index `contact_email_key`) and a phone, which is a row of `phone` in E.164 (`domain/value-object/phone.ts` over `libphonenumber-js`, Brazil when typed without `+`; one row per number and owner type, so a phone that only a deleted contact holds goes to the next contact that asks for it). The database asks for neither, since a contact of a channel may have none; the dashboard and the import ask for one. Deleting is soft, and an import with the contact's e-mail or phone brings it back (`ImportContactsUseCase`: up to 500 lines, matched by e-mail, else by phone; it fills only what a line carries and rejects a bad line with its position). The dashboard's list (`POST /contacts/list`) pages by keyset (`created_at, id`), says the total of the filter and searches through indexes only: trigram on `contact_search_text(name, email)` and on `phone.e164`. A tag's label is one per account whatever its case (`tag_label_key`); deleting a tag is for good and takes it off every contact. `messaging_identity` (how each channel reaches a contact) is created empty, for when the chats get their contact | `phone`, `contact`, `tag`, `contact_tag`, `messaging_identity` |
| `auth` | sign-in / sign-up / Google / refresh / sign-out, password reset, e-mail verification PIN, profile and avatar, account deletion, JWT scopes, the local-only quick login (`dev.routes.ts` + `localOnlyMiddleware` + `IDevUserRepository`) | `password_reset_token`, `email_verification_pin` |
| `user` | the user entity and port, the cached repository, the sign-up transaction (which creates `account` + `user` together) | `user` |
| `devices` | both types of device, as everybody reads them. `findById` only knows the unofficial ones, `findOfficial` the official ones, and only what serves both uses `findAny`. For the unofficial number: register, pairing (QR or code), connect, disconnect (pauses), unlink, webhook URLs, groups; the gateway port and its connector adapter. Every type: the device's own profile (name, number or username, about, photo in `device.avatar_key`, `GET /devices/:id/avatar`), read by the `device-profiles` loop when asked (`POST /devices/:id/profile-refresh`) and after each connection, through the port `IDeviceProfileSource` that `messaging`, `whatsapp-official` and `instagram` each register under `DI_TOKENS.DeviceProfileSource` | `device`, `device_whatsapp`, `device_webhook` |
| `conversations` | the inbox of every type, kept for good: chats, messages (in clear) with their reactions, and search, plus the read receipts. The dashboard's inbox (`POST /chats/list`, `GET /chats/summary`, `POST /chats/messages/search`) pages by keyset (`last_message_at, id`) and never reads the messages: the chat itself has the newest message and the unread count (only the trigger `message_sync_chat` writes them), and `waiting_since`/`answered_at` (the tab "waiting") and `has_post_messages`, which whoever inserts a row of `message` writes in the same transaction with `core/database/chat-activity.ts` (`recordChatActivity` after each row that was really inserted, `mergeChatActivity` when two chats become one; the connector has the same statement in `trackChat`: change both together). The search goes through indexes only: trigram on `chat_search_text` for the chats, and full-text (`simple`, prefixes) on `message_search_text(content)` for the words of the messages. It owns the files, which have no table: the file of a message is columns of the message itself (`media_status`, `media_key`, `media_attempts`, `media_next_at`; `GET /media/:id` takes the message's id). Whoever inserts a message with a file writes `media_status = 'PENDING'` (no trigger does), and the media loop (`runMediaStore` in `infrastructure/job/media.job.ts`, the loop `media-store`, every 5 s in each API process) claims the pending ones with `FOR UPDATE SKIP LOCKED`, copies each from its channel to the storage (`StoreMessageMediaUseCase`), tries again after 1, 2, 4, 8 minutes and gives up as FAILED on the fifth try; the same loop deletes the file of a message that was deleted (`releaseDeletedInternal`: the row is cleared and the key deleted when no other message has it, since a message sent again shares the file of the one that failed). The photo of a chat is fetched by the same loop, 4 a round and again after 7 days (the optional `IChannel.fetchAvatar`), and the file it replaces is deleted by `FetchAvatarUseCase` after the chat has the new one; `GET /media/avatars/:chatId` and `GET /media/:id` answer a link of the storage that expires in minutes, or the file read live while it is not stored. An upload of `POST /media` has no row either: it is the file `uploads/<account>/<uuid>` (`uploadKey`; the account in the path is what makes it the account's, and an id that is not a UUID never reaches the storage), whose type, size and age the storage says (`IStorageProvider.stat`); it can be sent for 24 h, and only the bucket's own lifecycle rule deletes it, after 7 days (`infra/README.md`, "Media in S3"), and an account uploads at most `UPLOADS_PER_DAY` files a day, counted in the cache. A send with `media: { id }` copies the upload to the message's own file before the channel is asked (`SendChannelMessageUseCase`: `CopyObject` to `mediaKey(account, device, sha256(idempotencyKey + upload)[:32])`, so the same request copies to the same place), the message is saved with `media_status = 'STORED'` and that key, and a copy that no message kept is deleted when the send is refused (`isKeyUsed`). No trigger and no daily task deletes a file: deleting a device deletes its two folders (`deleteDeviceFiles` in `shared/util/stored-folders.ts`, after the commit and best-effort), and each use case that replaces a photo deletes the old file. It owns the channel port (`domain/provider/channel.interface.ts`: send, mark as read, find a send, open a file) and `ChannelRegistry`, the only place that picks a channel by the type of the device and refuses what `CHANNEL_CAPABILITIES` and `CHANNEL_MEDIA` (`@pingo/shared-types`) do not allow. The use cases of `application/use-case/channel-messages/` (send, find a send, mark as read, react, delete) are the one way the API and the MCP act on any device. `messaging`, `whatsapp-official` and `instagram` each implement it in `application/service/<channel>-channel.service.ts` over their own use cases and register it under `DI_TOKENS.Channel`. The connector, `whatsapp-official` and `instagram` write it; a reaction is never shown as a message: it is a row of `message` with `content_type = 'reaction'`, `content = {"reaction":{"emoji"}}` (empty when it removes one) and `target_wa_message_id` (the provider's id of its message; `reply_to_message_id` too when that one is stored), unique by `(chat_id, wa_message_id)` so a redelivery stores nothing. Nothing is replaced: a message shows, for each side of a private chat and for each member of a group, the newest of those rows (`occurred_at`, then `created_at`, then `id`), and one of ours counts only once the channel took it (status not PENDING, SENDING, FAILED or UNCERTAIN). `core/database/save-message-reaction.ts` writes it and adds the event `message.reaction` only when what people see changed (`tellReactionChange`); the read of a conversation and the connector (`shownReaction`) decide the same way: change them together. `message` is also the send queue of every channel: a send is a row of it from the moment it is accepted (`outgoing` is what was asked, `idempotency_key` + `request_hash` make a request the same one, unique by `(device_id, idempotency_key)`), so there is no outbox table. Two kinds of row are no message of the chat: a reaction (received or sent) and a delete for everyone that Pingo sends (`content_type` `reaction` / `revoke`). No read lists such a carrier, no search finds it, no preview shows it, no wait counts it as an answer and no read mark counts it; the live stream tells a reaction row only as `message.reaction` of its target (when it is stored, when its status changes and when its content does), and the `message.status` of one that Pingo sent carries `messageType`. Every new read of `message`, and every new notifier of one, leaves the carriers out with the shared predicate of `core/database/reaction-carrier.ts` (`NOT_A_CARRIER`, `notACarrier(alias)`), never a hand-written `content_type <> 'reaction'`. `outgoing` of a settled row is cleared after 30 days by the daily task `rawPayloads` (`core/service/background/daily.ts`) (a failed message can be sent again only while it has it). Why a message failed is `error_code` / `error_reason` / `error_details`, read by `domain/value-object/message-error.ts` (`MessageErrorDTO`, one list of reasons for every channel). A failed message is sent again as a **new** message under a new key (`ResendMessageUseCase`, `POST …/messages/:messageId/resend`, `IChannel.resend`): nothing sends a failed message again by itself. The two Meta channels send in the request itself with `application/service/send-now.ts` (save PENDING → ask Meta → save what it said; `FailedSendError` is 422 `META_REQUEST_FAILED` or 503 `META_UNAVAILABLE` and names the message); a send that a dead process left PENDING is failed as `interrupted` by the repeating job `interrupted-sends` (`core/service/background/interrupted-sends.ts`, in every API process, every minute, only what is older than two minutes). The chat is all there is about a person: its identifiers, name and photo (`avatar_key`, of a private chat as of a group) are its own columns, and there is no `contact`. A chat is opened by number (`POST /chats`, "Nova conversa", through the optional `IChannel.startChat` of WhatsApp and official) and soft-deleted (`DELETE /chats/:id`, `chat.deleted_at`): every list, search and count (inbox, tabs, summary, public `listChats`, the waiting chats, the avatar fetch of the media loop, a manual history sync) leaves a deleted chat out, every lookup by identity (a send, a save of a channel, a receipt) still finds it, and a new message (`recordChatActivity`, in the transaction that stores it) or a send or start brings it back | `chat`, `message` |
| `events` | the read side of the per-device event log: cursor, gaps and long poll. The connector writes it, and the API appends its own events to it (`core/database/append-device-event.ts`: the chats that wait, and what `whatsapp-official` and `instagram` receive). Also the dashboard's live stream (`GET /events/live`, Server-Sent Events): the triggers of the migration `live_events` tell `NOTIFY live_events` (ids only) whenever a message, a reaction, a file, a chat or a device changes, whoever wrote it; each replica listens on one connection (`PgLiveEventsListener`) and tells the streams of the account. It never replays: after a reconnection or `resync` the dashboard reads again | `device_event_stream`, `device_event` |
| `messaging` | the sends of the **unofficial** devices: admission to the send queue, which is `message` itself (a PENDING row with `outgoing`, `send_after`, `expires_at`, `is_first_contact`): one send use case for every surface (idempotency, recipient, first-contact limit), the resend of one that failed (never of an `UNCERTAIN` one) and the status. The connector claims the row, sends it, settles it and sets the pace | its sends in `message` |
| `alerts` | internal problem e-mails to who operates this Pingo: the state of every paired device, the connector and the database, checked every 30 s; one e-mail per problem, and one when a connection or service is back | `alert` |
| `replies` | the chats that wait for an answer: who waits (one SQL query for every type of device, over `chat` and `message`, with two flags per channel: whether only an open window counts, and whether notices are skipped), the event that calls an agent once for many of them, the reservation and the dismissal. What was done is three columns of the chat, each compared with `message.created_at`: announced up to `announced_at`, reserved until `reserved_until`, dismissed up to `dismissed_at`. So `created_at` is when the message was stored, with its chat locked, and never when its transaction began: every insert of a `message` writes it (`core/database/stored-at.ts`; the connector's `insertMessage`). A change that writes several chats locks them in the order of their ids first, as every merge does, so it cannot deadlock with whoever stores a message. Its rules are in `IRepliesRepository` | the columns `announced_at`, `reserved_until` and `dismissed_at` of `chat` |
| `whatsapp-official` | Meta's Cloud API, from end to end: credentials and health, the signed webhook (applied in the request itself, before the 200: no saved body, no queue; only a failure that may pass, by `isTransientError` of `shared/error`, answers 5xx so Meta sends it again, and an item that would fail the same way every time is logged, reported and skipped; each number is looked up, and its device marked, once per batch; a status or a change of id that came before what it is about is tried again in memory by `shared/util/retry-later`, once per item however often Meta delivers it), who is on the other side, the 24 h window, its sends (synchronous: `SendOfficialMessageUseCase` saves the message, asks Meta in the request and saves the answer, through `IOfficialSendsRepository`; no queue, no retry, a resend is a new message), media (a file uploaded to Meta has no row: `POST /media` answers Meta's id signed for the device, `officialMediaRef`, and a send takes only an id with that device's signature) and templates (imported in the request by `POST /official/templates/sync`, and in the background when Meta's template webhook arrives) | `whatsapp_official_account`, `device_whatsapp_official`, `message_template`, its sends in `message` |
| `instagram` | Instagram professional accounts, from end to end: the token (sealed per device) and its health, the signed webhook (applied in the request itself, as in `whatsapp-official`; the profile of who wrote is asked of Meta after the message is saved, and never waited for; what a comment or a mention asks of Meta goes last in the batch, for 5 s at most), the person (`igsid`) and its profile photo (fetched by the `media-store` loop: `InstagramChannel.fetchAvatar`), the 24 h window of the Direct, its sends (synchronous, as in `whatsapp-official`, through `IInstagramSendsRepository`; a ❤ reaction is a carrier row; Meta's send answers with one id and the echo comes with another, so an echo is the send that already has its `mid`, or else the oldest send of the chat with the same content that no echo claimed yet, which takes that `mid`, whether Meta answered the send or not), edits, reactions, and the comments and mentions with their answers. A comment or a mention is a message of the chat of who wrote it (by @username; a chat with only the username merges into the direct-message one), and nothing else: the interaction's id is that message's id, its `wa_message_id` is `comment:<id>` / `mention:<id>` / `mention:media:<mediaId>`, `sender_jid` is the author's id and `content.instagram.post` has the rest; one that Meta does not say who wrote is not kept. An answer is an OUTBOUND message that names it in `reply_to_message_id` (a `comment` in public, a `text` in private, with its `idempotency_key`): saved PENDING before Meta is asked, then SERVER_ACK (public, with Meta's comment id) or DELIVERY_ACK (private, in the chat of the person), or FAILED; one private answer that did not fail per comment, decided under the lock of the comment's chat (`PrismaInstagramInteractionsRepository`) | `device_instagram`, its comments, mentions, answers and sends in `message` |
| `webhooks` | outbound delivery to the customer's URLs: fan-out from the event log, HMAC-SHA256 signature, durable retries in Postgres (a lease per URL, in order), failed deliveries and resend | `webhook_delivery` |
| `public-api` | the token surfaces: REST (`/api/v1/*`, one set of routes per resource for every type of device: devices, chats, messages, reactions, media, templates, interactions) and MCP (`/api/mcp`), with one `pgo_` guard, `requireDevice` (the device of the path, and the channel's feature a route needs), per-token rate limit and public DTOs | none |

A new model belongs to exactly one module, and goes in that module's block of
`schema.prisma`.

**Migrations.** An applied migration is never edited or regenerated, and that includes
the baseline (`20261130000000_baseline`). `prisma migrate deploy` runs on every local start
(`yarn db:prepare`) and on every production boot, and it never re-runs a file it has
already applied. An edited one would leave existing databases silently out of date. Every
schema change is a new migration (`yarn db:migrate --name <name>`). A rule Prisma cannot
express, such as a CHECK (`api_token_scopes_chk`) or a partial unique
index, is written by hand in a migration created with `--create-only`. (The baseline was replaced
once, for the official WhatsApp, with every database emptied: `infra/RUNBOOK.md`.) A `///` note in
`schema.prisma` records it, because no later diff will recreate it.

## 10. Comments

**Code speaks for itself.** A comment exists only if it answers "yes" to one of:

1. Does it explain a complex business rule the code can't show by itself?
2. Does it warn about a security risk, a race, or an incident that already happened?
3. Does it state a contract the signature can't carry (a system-triggered port method
   that has no tenant, a registration that must be a singleton)?

When it exists, it is short, in English, and next to the line it explains. Don't write
JSDoc that restates a signature, narration of the next line, banners, history ("this
used to..."), or paths that no longer exist. A behavior that only a comment described
(e.g. "idempotent: doesn't fail if already deleted") becomes a spec, not a comment.
Older files have more comments than this. Trim them when you change the code they
describe, never as a separate sweep inside a feature (R27). See `B-L2`.

## 11. Named exceptions

The standard has no implicit exception. These exist today. Don't copy them:

| Exception | Why it exists | Leaves when |
|---|---|---|
| `google-sign-in.use-case.ts` imports `google-auth-library` | the Google token check was never put behind a port | the sign-in is next changed: move it to an adapter |
| `core/http/middlewares/rate-limit-store.ts` imports `ioredis` | `express-rate-limit` needs its own Redis client, outside the cache port | permanent |
| `core/http/middlewares/auth.middleware.ts` imports the `user` port and the JWT scopes of `auth` | the session guard is chassis, but it needs the user row and the scope names | a port in `shared/provider` covers both |
| `core/database/prisma/repositories/index.ts` re-exports a module's repository | a leftover from the layer-first tree; nothing imports it | it is deleted |
| `webhooks/domain/entity/webhook-event.ts` has no `.entity.ts` suffix | it holds payload types, not an entity class | it becomes a class |

## 12. Where do I put X? (cheat sheet)

`<m>` is a module (`modules/<m>`).

| Creating... | Goes in |
|---|---|
| entity | `<m>/domain/entity/<x>.entity.ts` |
| status union or pure rule | `<m>/domain/value-object/<x>.ts` |
| repository port | `<m>/domain/repository/<x>-repository.interface.ts` |
| port for a product-specific service | `<m>/domain/provider/<x>.interface.ts` |
| port any module may use | `shared/provider/<x>-provider.interface.ts` |
| use case | `<m>/application/use-case/<feature>/<action>-<x>.use-case.ts` |
| logic shared by use cases | `<m>/application/service/` |
| domain event subscriber | `<m>/application/listener/register-<x>-listeners.ts`, wired in `gateway-boot.ts` |
| Zod input/output | `<m>/application/dto/<x>.dto.ts` |
| shape the web also reads | `packages/shared-types/src/` (then `yarn shared:build`) |
| controller / route | `<m>/infrastructure/{controller,route}/` |
| Prisma repository | `<m>/infrastructure/repository/prisma-<x>.repository.ts` |
| cache in front of a repository | `<m>/infrastructure/repository/cached-<x>.repository.ts` |
| adapter for a service one module owns | `<m>/infrastructure/provider/` |
| generic adapter (Redis, S3, mail...) | `core/provider/<kind>/` |
| periodic work | `<m>/infrastructure/job/<x>.job.ts` |
| a new area | `modules/<name>/` + `<name>.module.ts`, called by the container |
| helper with a business name | `<owner>/util/` |
| generic helper | `shared/util/` |
| middleware for any route | `core/http/middlewares/` |
| middleware for one module's surface | `<m>/infrastructure/middleware/` |
| env var | `core/config/schema/<concern>.schema.ts` + `apps/api/.env.example` + `infra/.env.prod.example` (`env-example.spec.ts` fails otherwise) |
| error code | `packages/shared-types/src/error-codes.ts` + the 3 locales in `shared/i18n/locales` |
| test factory, in-memory repository, fake | `<owner>/test/` |
| cross-module mock | `src/test/mocks/` |
| seed or local database tooling | `apps/api/prisma/` |
