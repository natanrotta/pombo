# Deploy — Guide

Operate production **from your terminal**, without SSHing into a host. Four guided commands — each one prompts for what it needs (arrow-key selection, default = Cancel on anything that touches production), streams the run live, and verifies `/api/health`:

```bash
yarn make-tag         # build the version vX.Y (tests + boot-smoke → GHCR + git tag)
yarn deploy           # ship a version to production and verify /api/health
yarn rollback         # re-ship a previous version
yarn monitor-status   # health of the services on one screen (Backend · Banco · App · Site)
```

**A deploy never drops the WhatsApp connections by itself.** Each version has two images, the API and the **connector** (the service that owns the WhatsApp sessions). `yarn deploy` always ships the API and asks whether to replace the connector too; the default keeps the running one. Replace it on the first deploy, or when the version changes `apps/connector`: the numbers drop for a few seconds and come back by themselves, with no new pairing.

Nothing builds or ships the API on push — cutting and shipping a version is always explicit. Only the static web deploys on its own (Cloudflare Workers, on push to `main`).

## Prerequisites (once)

- **Docker** running and **Go** installed: `yarn make-tag` tests and builds everything on your machine.
- `gh auth login`, then `gh auth refresh -h github.com -s write:packages` (to publish the images). `yarn deploy` uses the same login to pull them on the server, in a temporary Docker config that is erased at the end. To use a narrower token there, export `GHCR_TOKEN` (`read:packages` only).
- **Targets:** `cp infra/deploy.env.example infra/deploy.env` and fill in `API_URL`, `WEB_URL`, `APP_HOST` and `GH_REPO`. The file is gitignored; a variable exported in your shell wins over it.
- **Your SSH key** on the server, and the server ready: `make host-setup` (`infra/RUNBOOK.md` › A).
- Run the commands **from inside the repo**.

Nothing here needs GitHub Actions. The variants that use it are `yarn make-tag:actions`, `yarn deploy:actions` and `yarn rollback:actions` (they need the runner, `infra/RUNBOOK.md`). They do not send the compose file: run `make sync-compose` before them.

> ⚠️ **The first deploy of the rebuild starts on empty databases.** Never ship it with a plain `yarn deploy`: follow
> "D) The rebuild: start on empty databases" in `infra/RUNBOOK.md` (wipe, `prisma migrate deploy`, then the API and
> the connector, in this order). Its release notes are in "Release notes that change how to deploy".

## How it works

1. **`yarn make-tag`** — needs a clean checkout equal to `origin/main` (`DEPLOY_REF` overrides the branch). It asks for the version (**minor** `v1.4 → v1.5`, **major** `→ v2.0`, or an exact `vX.Y`), and then, on your machine: type-check · API and connector tests · migrations (only additions since the last tag, and no drift from `schema.prisma`) · `linux/amd64` build of both images · **boot-smoke** (the previous version's schema, then the new API and connector on top of it) · push to GHCR as `:vX.Y` + `:latest` · git tag. A failure before the push leaves **no image and no tag**.
2. **`yarn deploy`** — shows the live version, lists the 3 most recent tags (or type another), asks whether to replace the connector (when the server has none, it goes along), asks for confirmation, and then, over SSH: checks the env files, the database and the Redis · sends the compose file **of that tag** · pulls the images · `prisma migrate deploy` in a temporary container · API (an old worker container is removed) · connector, if it is being replaced (each one has to become **healthy**) · records the live images in `infra/app/.env` · checks `/api/health` on the server (version and connector) and then from outside. It stops at the first step that fails, says whether production was touched, and shows the end of its output and where the full log is. It never reverts by itself. If only the last step fails, the version **is** live: the problem is DNS, Cloudflare, the certificate or Caddy.
3. **`yarn rollback`** — the same command: pick an older version (the list marks it as a rollback). Its image is already in GHCR, so there is no rebuild. Migrations are **not** reverted: keep them additive, so that the previous version still runs on the current schema.
4. **`yarn monitor-status`** — queries the configured targets in parallel and prints a panel (below). Read-only.

## Step-by-step release

1. Merge `develop → main` (the web deploys on its own; the API does **not**).
2. `yarn make-tag` → choose the version → `vX.Y` is published.
3. `yarn deploy` → select `vX.Y` → keep or replace the connector → confirm → watch until ✅.
4. `yarn monitor-status` → the Backend is on the new version and everything is up.

**Rollback:** `yarn rollback` (select a previous version). Old images stay in GHCR → reverting takes seconds.

## `yarn monitor-status` — what it shows

**Backend** and **Banco** are the critical services (exit `1` if either configured one is down; `0` otherwise). A target that is not configured is skipped.

```
📊  Pingo — status de produção

  Backend   api.your-domain.tld/api/health
  ● ONLINE   HTTP 200 · 131ms
     versão      v1.12 · última publicada
     estável     sim
     uptime      5h 38m
     gateway     14/15 dispositivos conectados
     migrations  ✓ em dia · 0 pendentes

  Banco     servidor 203.0.113.20 · via SSH
  ● NO AR
     status      aceitando conexões
     migração    20261130000000_baseline  1 aplicadas · 0 pendentes
     versão      PostgreSQL 15.8

  App       app.your-domain.tld
  ● ONLINE   HTTP 200 · 113ms
     versão      ddcbe65 · main · há 21min

  Site      your-domain.tld
  ● ONLINE   HTTP 200 · 106ms
     versão      — (site não publica version.json)

  ✨ tudo no ar · 4/4 · 1.1s
```

**Where each field comes from:**

- **Backend** — `GET /api/health` (public): `version`, `ok`, `uptimeSeconds`, `gateway.connector` (`up`, `down` or `unauthorized`: the two services have different tokens) and `gateway.devices`, the counts the connector last saved (both absent when `WHATSAPP_ENABLED=false`), and the drift against the newest local git tag. `migrations` comes from the Banco block; without SSH it is inferred from a healthy boot.
- **Banco** — **SSH into the server** (`DATA_HOST`, or `APP_HOST` when it is blank) (same path as `make db-status`, no token): `pg_isready`, `_prisma_migrations` (latest + applied/pending), Postgres version. `/api/health` deliberately omits DB internals (fingerprinting). Without SSH the block degrades to "NO AR (inferido)".
- **App** — `GET WEB_URL/version.json` (written by `yarn build:web`): commit + branch + build time.
- **Site** — `GET SITE_URL/` — status only.

## Versioning

The version is a git tag **`vMAJOR.MINOR`** (e.g. `v1.5`), stamped into the image (`APP_VERSION`, plus `GIT_COMMIT`) and exposed at `/api/health`. `yarn make-tag` validates the format, refuses an existing tag, and warns when a build is already running.

## Advanced infra (Makefile)

The Makefile is the rare layer underneath — it reads the same `infra/deploy.env` (`make VAR=…` overrides it). `make help` lists everything.

```bash
make host-setup               # prepare the server from scratch (safe to repeat)
make apply-env                # .env.prod changed? recreate the API with the live image
make deploy-direct TAG=vX.Y   # fallback without the guided command (uses the compose file on the server)
make deploy-direct-connector TAG=vX.Y   # after it: replaces ONLY the connector (drops the connections for seconds)
make runner-setup             # register the self-hosted deploy runner on the server (optional, once)
make app-status / db-status   # DEEP status (containers, version, gateway, disk, backup)
make logs / logs-connector / logs-caddy   # tail the logs (Ctrl-C to exit)
make ssh-app                  # SSH into the server
```

## Special cases

- **Migrations:** `yarn deploy` applies them before it replaces the API, and the image entrypoint runs them again on boot, when none is left — don't run them by hand; `yarn monitor-status` shows applied/pending. That is correct with the **single** production replica. A second API replica needs `RUN_MIGRATIONS=false`. The connector always has exactly one: a database lock makes a second one refuse to start.
- **`.env.prod`:** lives on the server (`/opt/pingo/app/infra/.env.prod`), outside the image. `make host-setup` creates it from `infra/.env.prod.example`, with its secrets, and never changes an existing one. Edit it there, then run `make apply-env`: a `docker compose restart` does not read it again. `APP_VERSION`/`GIT_COMMIT` stay commented (an `env_file` value would mask the stamped version). With Actions, the runner must be able to **read** the file — the pre-flight aborts with "PRODUCTION UNTOUCHED" otherwise.
- **`.env.connector`:** next to it (template `infra/.env.connector.example`), also outside the image and created by `make host-setup`. `DATABASE_URL` and `CONNECTOR_TOKEN` must match `.env.prod`. After a change: `make deploy-direct-connector TAG=<its version>`.
- **Never run `docker compose up -d` without a service name** on the server: it can recreate the connector too, which drops the connections.
- **The rebuild:** its first deploy wipes the databases and every number is paired again (the warning above). `yarn rollback` across it does not work: go back by restoring the backup taken before.
- **Background work, S3 and the live stream:** what runs in which process (once per cluster or per replica), the bucket's lifecycle rule and what the proxy must do for `GET /api/events/live` are in `infra/README.md`.
- **Web:** automatic on push to `main` (Cloudflare Workers, `infra/RUNBOOK.md` › A). Its `VITE_*` variables are configured there, not in `infra/`.

## Meta app configuration

The official WhatsApp and Instagram connect **only** through "Log in with Facebook" (Facebook Login for Business): the login answers with a code, and the API exchanges it for the business's system-user token, which does not expire. The browser never holds a token. There is no other way to connect either channel.

- **One Meta app** for the whole Pingo (`META_APP_ID`, `META_APP_SECRET`): its secret signs every webhook.
- **Use cases** to add to the app:
  - "Connect with customers through WhatsApp"
  - "Manage messaging & content on Instagram"
  - "Manage Pages" (for `pages_manage_metadata`)
  - "Messenger from Meta" (for `pages_messaging`)
- **Two Facebook Login for Business configurations**, both of the type **System-user access token** with expiration **Never**. WhatsApp uses the login variation "WhatsApp Embedded Signup"; Instagram uses "General" with the assets **Instagram accounts** and **Pages**:

  | Channel   | Permissions                                                                                                                                                                                | Its id goes in                    |
  | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
  | WhatsApp  | `whatsapp_business_management`, `whatsapp_business_messaging`                                                                                                                              | `META_WHATSAPP_SIGNUP_CONFIG_ID`  |
  | Instagram | `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`, `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `pages_messaging`, `business_management` | `META_INSTAGRAM_SIGNUP_CONFIG_ID` |

  A business has **one** system user per app, and it keeps the permissions of the **last** configuration it logged in with. Give **both** configurations the permissions of **both** rows, or connecting one channel takes the other's away.

  **WhatsApp without the Embedded Signup.** Meta only opens the Embedded Signup (the template "WhatsApp Embedded Signup Configuration…") to a verified Tech Provider; until then its window answers "can't onboard customers right now", and a "General" configuration of system-user token reaches no WhatsApp account. Use instead a "General" configuration of the type **User access token**, expiration **60 days**, with `whatsapp_business_management` and `whatsapp_business_messaging`, and set `META_WHATSAPP_SIGNUP_GRANT=token`: the login answers with the person's token, which reaches the accounts that person manages. Meta extends its access to data only on a new login (about 90 days), so nothing renews it by itself: the device warns 14 days before the end, with a **Reconectar** button that opens the login again, and the daily task marks it disconnected (`CREDENTIALS_INVALID`) once the date passes. Back to `code` (the default) once the Embedded Signup is available.

- **Webhooks:** callback URLs `https://<api>/api/webhooks/whatsapp-official` and `https://<api>/api/webhooks/instagram`, both with `META_WEBHOOK_VERIFY_TOKEN` as the verify token.
- **An unpublished app** only receives events from people with a role on the app.
- **An Instagram account must be linked to a Facebook Page that the person administers**, and that Page must be ticked in Meta's window: a login that reaches no Page of the account is refused, because Meta would never call about it.

The step-by-step and the day to day are in `infra/RUNBOOK.md` › E and E2.

## Database backup

An encrypted dump (`age`) to offsite object storage twice a day, keeping the most recent dumps + GFS weekly/monthly, fully automated (systemd timers).

```bash
make backup-now       # run a dump now + log
make backup-check     # verify retention
make backup-status    # timers + count/latest dumps offsite
make restore-drill AGE_KEY=/path/backup-age.key   # restore rehearsal (does not touch prod)
```

Activation (once — secrets + `make backup-setup`): **`infra/RUNBOOK.md`** · detail: `infra/backup/README.md`.

---

Architecture + runbook + backlog: **`.claude/skills/devops/reference.md`** · infra artifacts: **`infra/`** (`infra/README.md`) · operations: `make help`.

The dump covers the whole database, including the `whatsmeow` schema, which holds the WhatsApp sessions: whoever opens it controls every paired number. **The messages are not encrypted in it either:** whoever opens it reads the conversations of every account. It does **not** include `MESSAGE_ENCRYPTION_KEY`, which seals the receivers' webhook secrets. Keep a copy of that key in your vault, away from the backups: without it, those secrets have to be set again. Before you restore, read "Restore and the WhatsApp sessions" in `infra/RUNBOOK.md`.
