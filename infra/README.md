# infra/ — production artifacts (operational cheat-sheet)

Architecture, runbook and backlog: [`.claude/skills/devops/reference.md`](../.claude/skills/devops/reference.md) (single source).
Deploy guide: [`DEPLOY.md`](../DEPLOY.md). One-time activation: [`RUNBOOK.md`](./RUNBOOK.md). Operations: [`Makefile`](../Makefile) (`make help`).

> **Golden rule:** Postgres and the two Redis never publish a port. The API, the worker and the connector reach them
> by name, on the private Docker network `pingo`. **A backup only "exists" after a tested restore-drill.**

Everything runs on **one server**. `make host-setup` copies this folder to `/opt/pingo/app/infra` (the paths below are
relative to it); it is not a git checkout. Running it again recreates Caddy (seconds), and a database or Redis whose compose changed; it
never updates Docker, which would drop the WhatsApp connections.

```
infra/
  setup-host.sh                    prepares the server from scratch, and is safe to repeat (`make host-setup`)
  deploy.env.example               YOUR machine: deploy targets for yarn + make (copy to deploy.env — gitignored)
  .env.prod.example                the API production env (the server has .env.prod; drift-gated by a spec)
  .env.connector.example           the connector env (the server has .env.connector)
  app/docker-compose.prod.yml      API (127.0.0.1:3333) + worker + WhatsApp connector; `yarn deploy` sends the tag's own
  app/docker-compose.caddy.yml     Caddy (80/443, host network)
  app/Caddyfile                    <API_DOMAIN> → localhost:3333 (origin cert · body untouched · no buffering)
  app/.env                         server only, no secret: API_DOMAIN and the images that are live
  app/setup-github-runner.sh       optional deploy runner, only for `yarn deploy:actions` (`make runner-setup`)
  data/docker-compose.data.yml     Postgres 15 + two Redis (cache, and queues with AOF and noeviction) + node-exporter
  data/secrets/ + data/.env        server only: the passwords of Postgres and of the two Redis
  backup/                          encrypted dump → R2, GFS promotion, retention check, restore drill, installer
  status-app.sh                    containers/image/version/gateway/disk — `make app-status`
  status.sh                        Postgres/Redis/disk/backup — `make db-status`
```

---

## Day-to-day operations

```bash
yarn make-tag          # build vX.Y (tests + boot-smoke → GHCR + git tag; nothing builds on push)
yarn deploy            # ship a version (pick among the 3 most recent / latest) and verify
yarn rollback          # re-ship a previous version (images stay in GHCR, no rebuild)
yarn monitor-status    # Backend · Banco · App · Site on one screen

make host-setup        # prepare the server, or apply a change made to infra/ (safe to repeat)
make apply-env         # .env.prod changed? same image, new env
make app-status        # deep status of the containers
make db-status         # deep status of Postgres, Redis and the backup
make logs              # tail the API logs (logs-worker, logs-connector, logs-caddy)
make ssh-app
```

Quick check without tooling: `curl -s https://<api-host>/healthz` (→ `ok`) ·
`curl -s https://<api-host>/api/health` (→ `{ ok, version, uptimeSeconds, gateway? }`).

## Ports and processes

| What | Where | Port |
|---|---|---|
| API container | `127.0.0.1` | `3333` (`API_PORT`) — only Caddy reaches it |
| Connector | network `pingo` | `4455`, **never published** |
| Postgres / Redis (cache) / Redis (queues) | network `pingo` | `db:5432` / `redis:6379` / `redis-queue:6379`, **never published** |
| node-exporter | network `pingo` | `node-exporter:9100`, **never published** |
| Caddy | public | `80`/`443`, open only to Cloudflare (ufw) |
| SSH | public | `22`, by key only |

The **API** (HTTP and MCP) runs as a single replica because it migrates on boot. The **worker** is the same image with `PROCESS_ROLE=worker` (queues, timers, webhooks): it never migrates, starts after the API, and can have more replicas. The **connector** owns the WhatsApp sockets and is always a single replica (guarded by a Postgres advisory lock). They are deployed separately, so a new API never drops a connection. Local dev uses `:4444` instead (`apps/api/.env`).

## Provision from scratch

1. **Server:** `make host-setup` — packages, Docker, swap, firewall, SSH by key only, secrets, database, Redis and Caddy.
2. **Cloudflare:** DNS, the origin certificate and Cloudflare Workers.
3. **First version:** `yarn make-tag`, then `yarn deploy`.
4. **Backup on day one**, and then `yarn monitor-status`, all green.

Step by step: [`RUNBOOK.md`](./RUNBOOK.md) › A and B.

## TLS + edge

Cloudflare proxies the API hostname; the origin uses a **Cloudflare Origin Certificate** with SSL "Full (strict)".
`setup-host.sh` creates the private key on the server, with a provisional certificate and the CSR that Cloudflare
signs: the key never leaves `/etc/caddy/certs/`. Alternatives (not used): DNS-01 with the Caddy Cloudflare plugin, or a
plain Let's Encrypt cert on a public origin.

The API trusts **one** proxy hop for the client IP (rate limits): Caddy rewrites `X-Forwarded-For` to
`CF-Connecting-IP`. A client cannot fake it because `80`/`443` only accept Cloudflare's ranges (`setup-host.sh`; run it
again to update them).

## Backup — `/etc/pingo/backup.env` (server)

```sh
AGE_RECIPIENT=age1xxxxxxxx           # PUBLIC age key (the PRIVATE one stays offsite)
RCLONE_REMOTE=r2
RCLONE_BUCKET=pingo-backups
HC_PING_URL=https://hc-ping.com/<uuid>
# optional: PG_CONTAINER, PG_USER, PG_DB, DAILY_RETENTION_COUNT (default 5), TMP_DIR
```

`make backup-setup` installs systemd timers: `pingo-backup.timer` (03:30 and 15:30) and `pingo-backup-promote@{weekly,monthly}.timer` (Sunday 04:00 · day 1 05:00). Details: [`backup/README.md`](./backup/README.md). ⚠️ **Enable and drill this before storing real customer data.**

## Background work — what runs where

There is no cron container and no node-cron: every repeating job is a timer inside the API image
(`apps/api/src/core/service/background/background-jobs.ts`), started by role (`PROCESS_ROLE`). **A timer runs in each
replica of its role**, and the next run starts only after the previous one ends. All state is in Postgres, so a
second replica is safe: what must happen once is claimed there.

| Job | Every | Roles | Once per cluster? |
|---|---|---|---|
| `alerts` (problems → e-mail to the operator) | 30 s | all | yes: each alert is claimed in Postgres (`claimDue`) |
| `api-usage` (request counters → `api_request`) | 10 s, and once on shutdown | `web`, `all` | no, by design: each replica flushes its own memory (a crash loses ≤ 10 s) |
| `queues` (the sweep: re-enqueues the work waiting in Postgres, feeds the nightly cleanup) | 15 s | `worker`, `all` | yes: the queue items are leased |
| `replies` (calls the agents of the chats waiting for an answer) | 30 s | `worker`, `all` | yes: a chat is announced once (`announced_at`) |
| `template-auto-sync` (imports again the templates older than 6 h, 20 WABAs per run) | 10 min | `worker`, `all` | yes: an import already running is not started again |
| nightly cleanup (`maintenance` queue) | once a day, from 03:00 America/Sao_Paulo | the worker's queue sweep | yes: one task per day, claimed in `maintenance_task` |

The nightly cleanup keeps: finished queue items 7 days, failed items and
dead letters 30, official media 30, the connection log 90, expired PINs and reset tokens 1, the
`raw` of messages 30, **API usage rows 2 days**, uploads 72 h, and deletes the files of what was deleted.

## Live stream (SSE) through the proxy

The dashboard keeps one `GET /api/events/live` open per tab (`text/event-stream`, cookie session, cross-origin with
credentials from the web's domain).

- **No buffering:** Caddy has `flush_interval -1`; Cloudflare does not buffer `text/event-stream`. Never add `encode`
  (gzip) to that route.
- **Timeouts:** the API sends a named `ping` event every **25 s**, and closes each stream after ~5 min (4–6, spread) so
  the browser reconnects and signs in again. Any idle timeout on the way (Cloudflare 100 s, Caddy none) must stay
  above 25 s. A stream that falls 1 MB behind is closed.
- **HTTP/2 to the browser:** Cloudflare speaks h2/h3 to the browser. On HTTP/1.1 each tab holds one of the browser's 6
  connections per origin, and a 7th tab hangs. Keep HTTP/2 on in Cloudflare (it is the default).
- **CORS with credentials:** `ALLOWED_ORIGIN` must be the web's exact origin (never `*`); the cookies are `SameSite=Strict`, so
  the web and the API must share the registrable domain (`app.x.tld` + `api.x.tld`).
- **Limit:** 20 streams per account and 5000 in all, per replica; above it the stream is refused (`429`) and the
  dashboard falls back to asking every 30 s.
- **Watch `pg_notification_queue_usage()`** (the `NOTIFY` queue that feeds the streams): it stays near 0. When it
  climbs, a listening connection stopped reading; at 1, `NOTIFY` fails and so do the writes that send it.
  `docker exec pingo-db psql -U <user> -d <db> -c "SELECT pg_notification_queue_usage()"`.

## Monitoring

- `yarn monitor-status` (API version/gateway, DB, web) · `/healthz` for an external uptime monitor.
- node-exporter, read by the API via `METRICS_APP_URL`.
- Backups: dead-man switch (healthchecks.io) · errors: Bugsnag (`BUGSNAG_API_KEY`) + `pino` logs (`make logs`).
- Disk: the status scripts flag ≥ 80%.
- The `NOTIFY` queue of the live stream: `pg_notification_queue_usage()` stays near 0 (see "Live stream" above).

## Media in S3 (outside the pg_dump scope)

Files live in `AWS_S3_BUCKET`, **not** in the database backup. Enable **versioning** on the bucket, plus the one
lifecycle rule below. The prefixes the API writes:

| Prefix | What | Who deletes it |
|---|---|---|
| `uploads/<accountId>/<uploadId>` | a file of `POST /media` (dashboard, `/api/v1`, MCP), usable for 24 h. It has no row in the database: a message sent with it gets its own copy under `media/` | **only the lifecycle rule: delete `uploads/` after 7 days**. The API never deletes one, so without the rule they stay for good |
| `media/<accountId>/<deviceId>/<id>` | the file of a message: copied from its channel, or from the upload it was sent with | the API: the media loop when its message is deleted, and the deletion of its device (the whole folder) |
| `avatars/<accountId>/<deviceId>/…` | the photo of a chat (fetched again every 7 days) and of the device | the API: when a photo is replaced, and the deletion of the device (the whole folder) |
| `avatars/<userId>.<random>.<ext>` | a user's photo: a **new key per upload**, so a cache never shows the old one | the API, on a change or a removal (only keys that start with `avatars/<userId>.`) |

No rule on `media/` or `avatars/`: the database points at them. The API deletes those best-effort, with no list of what is left to delete: a file it could not delete (the storage was down) stays, unreachable, until somebody removes it by hand. The old `instagram/` prefix is gone; delete what is
left of it, if any.

## Operator decisions / secrets

- **Production branch:** `main` — `yarn make-tag` only builds what is published there (`DEPLOY_REF` overrides).
- **GitHub:** only for the `:actions` commands, the repository **variable** `API_URL` (external verification). No secret beyond the automatic `GITHUB_TOKEN` (GHCR push in `build-api.yml`, pull in `deploy-api.yml` — logged out at the end of every job).
- **Server secrets:** `infra/.env.prod`, `infra/.env.connector`, `infra/data/secrets/`, `infra/data/.env`, `/etc/pingo/backup.env` and `/etc/caddy/certs/`. None of them is ever committed.
- **PITR (tier 2):** deferred — enable when the data justifies it.
