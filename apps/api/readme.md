# @pingo/api

REST and MCP API of the Pingo **multi-tenant WhatsApp gateway** — Clean Architecture on a module-first codebase.

**Stack:** Node.js · Express 4 · TypeScript · Prisma 7 (PostgreSQL 15) · Redis (caches, rate limits) · MCP (`@modelcontextprotocol/server`) · tsyringe (DI) · Zod · pino · Vitest.

---

## Architecture

Module-first: each domain owns its full vertical slice; the composition root wires everything with dependency injection. Where a file goes is defined by [`.claude/patterns/backend-modules.md`](../../.claude/patterns/backend-modules.md); how it is written, by [`.claude/patterns/backend.md`](../../.claude/patterns/backend.md).

```
apps/api/
├── prisma/                     # schema.prisma · migrations · seed.ts
└── src/
    ├── main.ts                 # boot: error reporter → shutdown plan → background jobs → listen
    ├── modules/<domain>/       # domain/ · application/ · infrastructure/ (+ co-located specs, test/ factories)
    ├── core/
    │   ├── config/             # env.ts + schema/ — Zod-validated environment (exits 1 on boot if invalid)
    │   ├── container/          # tsyringe DI container + DI_TOKENS
    │   ├── database/           # Prisma client, error mapper, DB status
    │   ├── http/               # Express app, routes, middlewares, logger
    │   ├── provider/           # cache, ci, cipher, event bus, hash, jwt, logger, mail, metrics, queue, storage
    │   └── service/            # error-reporter, lifecycle (graceful shutdown), scheduler, background (webhooks, replies, alerts and retention)
    ├── shared/                 # pure kernel: errors, i18n, DTOs, provider ports, utils
    ├── test/                   # cross-cutting test kit (mocks, factories)
    └── generated/              # Prisma client (git-ignored, `prisma generate`)
```

Path aliases: `@modules/*`, `@core/*`, `@shared/*`, `@test/*`, `@generated/*`.

**Request lifecycle:** `Route → validateRequest (Zod) → Controller → Use case (@injectable) → Repository (Prisma, scoped by account_id) → Entity`. Controllers are thin and return the `{ ok, data }` envelope.

## Modules

| Module | Responsibility |
|---|---|
| **auth** | Sign-up/in (password + Google), refresh, sign-out, password reset, e-mail-verification PIN, own profile/avatar, account deletion. |
| **user** | User identity core (entity + status + repository), consumed by `auth`. No HTTP surface. |
| **account** | The tenant (every user belongs to one) and its API tokens (`pgo_…`, stored as a SHA-256 hash): create, list, revoke. Each one has scopes and optional limits (devices, recipients). |
| **devices** | WhatsApp numbers: register, pair (QR or code), connect, disconnect (pauses), unlink, settings, groups, connection history, webhook URLs. The live connection belongs to [`apps/connector`](../connector/README.md). |
| **conversations** | The short-lived inbox the connector, `whatsapp-official` and `instagram` fill (not encrypted): chats, messages, search, read receipts, media on demand. A reaction is not a message of the chat: it is a `reaction` row of `message` that names its target (what a message shows is the newest row of each person; a removal is a row with an empty emoji, so a late older reaction cannot bring it back), read with the message it reacts to (`reactions`), and the event `message.reaction` (`onReceive` for theirs, `onSend` for ours). The file of a message is in the message too (`media_status`, `media_key`): a loop of the worker copies it from the channel to the storage, and deletes the file of a deleted message. |
| **events** | The per-device event log, read by cursor, with an optional wait. |
| **messaging** | One send use case for every surface (idempotency, recipient, first-contact limit) and the message status. The connector does the sending and sets its pace. |
| **instagram** | Instagram professional accounts as devices: connected with the login with Facebook in the dashboard (a user token of 60 days, on graph.facebook.com), the signed webhook (`/api/webhooks/instagram`: DMs, edits, reactions, comments, live comments, mentions), its sends (text, and images through S3; made in the request itself, a failed one is sent again as a new message), and the comments and mentions: each one is a message (`comment`, `mention`) of the chat of who wrote it, found by @username (a person who never wrote in a direct message has a chat with only the username, merged into their direct-message chat once its profile says the username), and the id of an interaction is the id of that message (one that Meta does not say who wrote is not kept); they count as unread and as the last message, but neither open the 24 h window nor wait for an answer. They are answered in the post (our answer is a message of that chat too) or once in private, and hidden. A post shared in a direct message is a `share`. The dashboard reads the state of the ones on screen (`POST /instagram/devices/:id/interactions/by-ids`) and the pictures through allowlisted proxies (`GET /instagram/devices/:id/posts/:mediaId/preview`, `GET /instagram/devices/:id/media/:messageId/preview`). |
| **replies** | The chats that wait for an answer, of every type of device (an official or Instagram one has no groups, and its own rules). Every 30 s it checks the devices with an `onWaiting` URL, and calls it once (`chats.waiting`) when enough chats have new messages or one waited too long. Agents read them with the MCP tool `whatsapp_waiting_chats`, which reserves them for 10 minutes. |
| **webhooks** | Delivery of the events to customer URLs: HMAC-SHA256 signed (`X-Signature` over `<X-Timestamp>.<body>`; `onReceive` and `onWaiting` can also carry the Standard Webhooks headers, with a secret created by their receiver, for receivers that require them), a durable queue in Postgres, retries, failed deliveries kept for a resend. |
| **public-api** | The token surfaces, with one guard and a rate limit per token: REST (`/api/v1`, with `/api/v1/official` and `/api/v1/instagram` for those types) and MCP (`/api/mcp`, thirteen tools: an official number only sends text there, an Instagram account text or an image, and two tools read and answer its comments and mentions, which also say their chat). |

## Endpoints

The routes are read from the code: each module mounts its own router, and `src/core/http/app.ts` +
`src/core/http/routes/index.ts` say where.

```
GET  /healthz                        liveness — plain "ok", no DB
GET  /api/health                     { ok, version, uptimeSeconds, gateway?, queues? } — version stamped by CI

/api/auth, /api/dev, /api/account    session, profile, local quick login, API tokens and usage
/api/devices, /api/official, /api/instagram   the devices of each type, their webhooks, templates, comments
/api/chats, /api/devices/:id/chats   the inbox: lists, messages, read, reactions, delete
/api                                 POST /devices/:id/messages (the dashboard's single send, any channel)
                                     GET /devices/:id/messages/:messageId · POST /devices/:id/messages/:messageId/resend · POST /media · GET /media/:id
/api/events/live                     the dashboard's live stream (SSE)
/api/webhooks/{whatsapp-official,instagram}   Meta's signed webhooks (raw body, no session)
/api/v1                              the public REST API (`pgo_` token), `src/modules/public-api`
/api/mcp                             MCP over Streamable HTTP, stateless
```

Session routes use cookies + CSRF; `/api/v1` and `/api/mcp` use a `pgo_` token (Bearer) and no CSRF. Reads that take a phone, a chat or a search are POSTs, so none of it ends up in a URL.

## Database

Prisma against PostgreSQL. The models are in `prisma/schema.prisma`; every change is a new migration in `prisma/migrations`. The connector uses the same database and keeps the WhatsApp session keys (secrets) in its own schema, `whatsmeow`, which Prisma does not manage.

The client is generated to `src/generated/prisma` (git-ignored) by `prisma generate` (runs on `postinstall`). In the container, `prisma migrate deploy` runs on boot (`docker-entrypoint.sh`, skip with `RUN_MIGRATIONS=false`).

## Environment

`yarn dev` (or any `yarn backend:up*`) creates `.env` from `.env.example` when it is missing, with random secrets, and adds the ones an older file does not have. To create it by hand: `cp .env.example .env`.

Only `DATABASE_URL`, `JWT_SECRET` and `MESSAGE_ENCRYPTION_KEY` are required (plus `CONNECTOR_URL` and `CONNECTOR_TOKEN` with `WHATSAPP_ENABLED=true`); everything else has a default or is optional (Redis, Resend, S3, Google OAuth, Bugsnag, rate limits, WhatsApp tuning). The schema lives in `src/core/config/schema/`, and `src/core/config/env-example.spec.ts` fails when `.env.example` or `infra/.env.prod.example` drift from it.

`WHATSAPP_ENABLED` turns on the calls to the connector. With `false` (the schema default), everything else works and connecting a device answers `WA_GATEWAY_DISABLED`. The API listens on `API_PORT` (schema default `3333` — the production container; the local `.env.example` uses `4444`).

## Commands

From the repo root:

```bash
yarn backend:up            # Postgres + Redis + this API (foreground)
yarn backend:up-d          # ...detached
yarn db:migrate            # prisma migrate dev
yarn db:reset-seed         # drop + migrate + seed
yarn db:prepare            # Prisma client + pending migrations + test user (runs on every start; local databases only)
yarn db:seed               # restore the test user (demo@example.com / Demo1234!)
```

Inside the workspace (`apps/api`): `yarn dev`, `yarn build`, `yarn test`, `yarn prisma:studio`.

Image: `docker build -f apps/api/Dockerfile --target runtime -t pingo-api .` (from the repo root). Release and deploy: [`DEPLOY.md`](../../DEPLOY.md).

## Testing

Vitest, with `*.spec.ts` co-located next to the code they test (use cases, entities, DTOs and controllers are mandatory):

```bash
yarn workspace @pingo/api test
```
