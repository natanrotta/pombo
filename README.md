# Pingo

> A multi-tenant **WhatsApp gateway for AI agents and integrations**: accounts connect their WhatsApp numbers (devices) and use them through a dashboard, **MCP** or a REST API with scoped tokens, and receive events on HMAC-signed webhooks. Pingo is the channel: it does not host agents. TypeScript monorepo — Turborepo, Prisma, Docker, and a full Claude Code agent/skill setup.

---

## What's inside

| App | Path | Stack | Dev port |
|---|---|---|---|
| **API** | `apps/api` | Node.js · Express 4 · Prisma 7 (Postgres 15) · Redis · MCP · tsyringe DI · Zod · Vitest | `4444` |
| **Connector** | `apps/connector` | Go · whatsmeow · pgx — owns the WhatsApp sessions and the sending | `4455` |
| **Web** | `apps/web` | React 19 · Vite 5 · Chakra UI 3 · TanStack Query 5 · react-i18next · Vitest + Playwright | `4000` |
| **Theme** | `packages/theme` | `@pingo/theme` — the design system (Chakra v3 tokens, semantic tokens, text styles, recipes), consumed as source | — |
| **Shared types** | `packages/shared-types` | `@pingo/shared-types` — the wire contract (DTOs, status unions, `ErrorCodes`, envelope) shared by API + web | — |

All but the connector are yarn/Turborepo workspaces.

## Requirements

- Node `>= 26.13` (pinned in `.nvmrc` — run `nvm use`; CI and the image use Node 26)
- Yarn `1.x` (Classic)
- Docker (local Postgres + Redis)
- Go `>= 1.27`, only to connect real numbers (`brew install go`; without it, `yarn dev` runs everything else)

## Quick start

```bash
nvm use                           # Node 26 (.nvmrc); Yarn refuses to run scripts on an older one
yarn install                      # API + web + shared-types + theme
# (optional) cp apps/web/.env.example apps/web/.env

yarn dev                          # creates apps/api/.env if missing, then Postgres + Redis, migrations, test user, API (:4444) + connector (:4455, with Go) + web (:4000)
```

Open **http://localhost:4000** and click **DEV Quick login** in the bottom-left corner, or sign in with `demo@example.com` / `Demo1234!`.

- **`apps/api/.env`:** the first start creates it from `.env.example`, with random secrets. In an existing file, a start only adds the generated secrets that are missing (and says which); nothing else changes, and nothing is created if the shell already sets `NODE_ENV` or `DATABASE_URL`.
- **Test user:** every start (`yarn dev`, `yarn backend:up`, `yarn backend:up-d`) runs `yarn db:prepare`. It regenerates the Prisma client, applies the pending migrations and restores the test user (password, status, verified e-mail, not deleted) without touching its devices or messages. It refuses to run unless `NODE_ENV=local` is set explicitly in `apps/api/.env` (as in `.env.example`) and `DATABASE_URL` points to one of this repo's local databases (`localhost:5442`, or `:5433` for e2e).
- **Quick login:** lists the active users of your local database and signs in with one click, no password. It needs `NODE_ENV=local` **and** `DEV_QUICK_LOGIN_ENABLED=true` in `apps/api/.env` (the `.env.example` default; add the line if your `.env` is older). The API answers it only to requests from this machine (so not with the API running in Docker, or through `VITE_HTTPS`). It refuses to boot with the flag on outside local, and the web production build does not include it.

**Pair a number:** Devices → Add → Connect, then scan the QR or use a code. Use a spare number while you test. With `WHATSAPP_ENABLED=false`, every endpoint still answers, and connecting returns `WA_GATEWAY_DISABLED`. With it on and the connector stopped, connecting answers 503.

**Connect an agent:** create a token on the **API & MCP** page (`/api`), which also has the steps for each client. The MCP endpoint is `/api/mcp`.

## Commands

### Run

| Command | What it does |
|---|---|
| `yarn dev` | Postgres + Redis + migrations + test user + API and connector (detached) + web. The API and the web have hot reload |
| `yarn backend:up` | Postgres + Redis + API in the **foreground** (you see the API logs) |
| `yarn backend:up-d` | Same, **detached** (logs → `/tmp/pingo-api.log`) |
| `yarn connector:up` / `yarn connector:up-d` | Build and run the connector with the settings of `apps/api/.env` (detached: logs → `/tmp/pingo-connector.log`). Run it again after a Go change |
| `yarn connector:down` | Stop the connector, letting it close its sessions |
| `yarn backend:down` | Stop the API + connector + web dev servers and the Docker services |
| `yarn web:up` | Web dev server on `:4000` |
| `yarn services:up` / `yarn services:down` | Postgres + Redis only (`docker-compose.local.yml`) |
| `yarn docker:reset` | Stop the services **and drop their volumes** (fresh database) |
| `yarn drop:all` | Stop and remove **every** Docker container on the machine (network-error escape hatch) |

> The API runs against the **built** `packages/shared-types/dist`; the web reads the package source directly. The root scripts above rebuild it for you — if you start the API any other way (e.g. `yarn workspace @pingo/api dev`), run `yarn shared:build` after editing the package.

### Database (Prisma)

| Command | What it does |
|---|---|
| `yarn db:migrate` | `prisma migrate dev` — apply/create migrations |
| `yarn db:deploy` | `prisma migrate deploy` — apply pending migrations only |
| `yarn db:reset` | Drop and re-apply every migration |
| `yarn db:prepare` | Regenerate the Prisma client + apply pending migrations + restore the test user (runs on every start; local databases only) |
| `yarn db:seed` · `yarn db:reset-seed` | Restore the test user · reset the database, then seed it |
| `yarn db:studio` | Open Prisma Studio |
| `yarn db:generate` | Regenerate the Prisma client |

(`yarn prisma:*` are the same commands under their original names.)

### Build / quality

| Command | What it does |
|---|---|
| `yarn build` | Build API + web + shared-types (Turborepo) |
| `yarn build:web` | Web production build + `dist/version.json` |
| `yarn type-check` · `yarn lint` · `yarn test` | The CI gate (`.github/workflows/ci.yml`) |
| `cd apps/connector && go test ./...` | The connector's unit tests ([the database ones](./apps/connector/README.md#tests) need one more variable) |
| `yarn workspace @pingo/web test:e2e` | Playwright against an ephemeral stack |
| `yarn format` | Prettier write |

### Deploy / ops

`yarn make-tag` · `yarn deploy` · `yarn rollback` · `yarn monitor-status` — the guided release flow. Targets live in `infra/deploy.env` (copy `infra/deploy.env.example`). See [`DEPLOY.md`](./DEPLOY.md) and [`infra/`](./infra).

## Architecture

- **API — module-first Clean Architecture** ([`apps/api/readme.md`](./apps/api/readme.md), [`.claude/patterns/backend-modules.md`](./.claude/patterns/backend-modules.md)). The domains are under `apps/api/src/modules` (`devices`, `conversations`, `messaging` for the unofficial WhatsApp, `whatsapp-official` for Meta's Cloud API, `instagram` for Instagram professional accounts, `queues`, `webhooks`, …); the chassis (config, DI, HTTP, providers, background jobs) lives in `core/`. Every read is scoped by `account_id`.
- **Connector — the WhatsApp sessions** ([`apps/connector`](./apps/connector/README.md), [`.claude/patterns/connector.md`](./.claude/patterns/connector.md)). A small Go service that is the **only** owner of the sockets (Postgres advisory lock). It shares Postgres with the API, so restarting or deploying the API never drops a connection.
- **Web — feature modules + sidebar shell** ([`apps/web/README.md`](./apps/web/README.md)). `apps/web/src/modules/{auth,devices,conversations,messaging,account,settings}` over a shared `AppShell`, data via DI repositories + TanStack Query, i18n in en/pt-BR/es.
- **Production** — static web on Cloudflare Workers; the API and its data on one server, where only Caddy is public, behind Cloudflare; encrypted offsite backups. Source of truth: [`.claude/skills/devops/reference.md`](./.claude/skills/devops/reference.md).

## Docker / infra files

| File | Purpose |
|---|---|
| `docker-compose.local.yml` | The local stack: `db` + `redis` (+ optional containers for `api` and `connector`) |
| `docker-compose.e2e.yml` | Ephemeral Postgres/Redis for Playwright e2e |
| `docker-compose.smoke.yml` | Boot smoke-test of the production images |
| `apps/api/Dockerfile` | The API image (`runtime` = production, `dev` = local compose) |
| `apps/connector/Dockerfile` | The connector image |
| `infra/` | Server setup, production composes, Caddy, backup, status scripts |

## Claude Code

The repo ships a complete Claude Code setup under `.claude/` (skills, agents, patterns, path-scoped rules, hooks) plus a root `CLAUDE.md` with the task flow.

## License

MIT.
