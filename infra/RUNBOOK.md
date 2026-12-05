# Activation runbook (one-time) — Deploy + Backup

Operational checklist to make **one-click deploy** and **database backup** fully functional in production.
The artifacts are already in the repo; what's left is the **secret/registration setup** (outside the repo,
done by the operator). Full detail: `.claude/skills/devops/reference.md` · backup: `infra/backup/README.md`.

> Recommended order: **0) targets** → **A) server, Cloudflare and first deploy** → **B) database backup**. All steps
> are safe to repeat. The GitHub runner is optional.

---

## 0) Targets — `infra/deploy.env` (your machine)

```sh
cp infra/deploy.env.example infra/deploy.env   # gitignored
# fill: API_URL · WEB_URL · APP_HOST · GH_REPO (owner/name) · optional SITE_URL / SSH_USER / IMAGE
```

The same file feeds `yarn deploy|rollback|monitor-status` and every `make` target; a variable exported in the
shell (or `make VAR=…`) wins over it. A target whose host is unset fails before any SSH.

---

## A) Server, Cloudflare and first deploy

### Server

1. Install your SSH key (it asks for the root password once): `ssh-copy-id -i ~/.ssh/id_ed25519.pub root@<server>`.
2. ```sh
   make host-setup
   ```
   It updates the system and installs Docker and swap, creates the secrets, starts the database, the Redis and Caddy,
   opens 80/443 only to Cloudflare, and **turns the SSH password off**. It checks first that this session used a key.
   If you ever lose the key, use the terminal in the provider's panel.
3. Store a copy of `/opt/pingo/app/infra/.env.prod` in your vault, away from the database backups. **Losing
   `MESSAGE_ENCRYPTION_KEY` makes the receivers' webhook secrets unreadable.** The messages are not encrypted.
4. Fill in the optional integrations that you use (Resend, S3, Bugsnag, Google) in that file. Before the first deploy
   there is nothing else to do; after it, run `make apply-env`. **Without `RESEND_API_KEY` no e-mail is sent:** the
   sign-up PIN only appears in `make logs`.

### Cloudflare

1. **Domain:** add it to Cloudflare, and change its nameservers at the registrar to the two that Cloudflare shows.
   Wait until it is **Active**.
2. **DNS:** an `A` record, `api` → the server's IP, **Proxied** (orange).
3. **Origin certificate:** SSL/TLS → Origin Server → Create Certificate → *Use my private key and CSR*. Paste what this
   prints: `ssh root@<server> cat /etc/caddy/certs/origin.csr`. Save the certificate that Cloudflare shows as
   `/etc/caddy/certs/origin.crt` on the server, and then
   `cd /opt/pingo/app/infra/app && docker compose -f docker-compose.caddy.yml restart`.
4. **SSL/TLS → Overview:** mode **Full (strict)**.
5. **Web:** Workers & Pages → Create application → connect the repository. It becomes a Worker that only serves the
   static files (`wrangler.jsonc`, at the root):

   | Field | Value |
   |---|---|
   | Project name | `pingo` (the same as `name` in `wrangler.jsonc`) |
   | Build command | `yarn build:web` |
   | Deploy command | `npx wrangler deploy` |
   | Preview command | `npx wrangler preview` (not used) |
   | Enable Preview builds | off |
   | Protect with Cloudflare Access | off |
   | Advanced settings › build variable `VITE_API_URL` | `https://api.<domain>/api` |
   | Optional build variables | `VITE_GOOGLE_CLIENT_ID`, `VITE_BUGSNAG_API_KEY` |

   They have to be **build** variables: Vite reads them during the build, so a change needs a new build. The production
   branch is `main`. Node comes from `.nvmrc`, and Yarn from `packageManager` in `package.json`.
   Then add the custom domain in the Worker's settings: `WEB_URL`, which can be the domain itself or a subdomain such
   as `app.<domain>`. The login only works there: its cookies belong to `.<domain>`, so `*.workers.dev` cannot sign in.

### Change the domain

1. Change `API_URL` and `WEB_URL` in `infra/deploy.env`, on your machine.
2. On the server, change `ALLOWED_ORIGIN`, `FRONTEND_URL`, `COOKIE_DOMAIN`, `API_PUBLIC_URL` and `MAIL_FROM` in
   `.env.prod` (an existing file is never changed by the script).
3. `make host-setup`, for Caddy and a new CSR (the key stays), and then `make apply-env`.
4. Repeat "Cloudflare" above for the new domain: DNS, certificate, SSL, `VITE_API_URL` (it needs a new build) and the
   custom domain. Everybody has to sign in again.

### First deploy

```sh
git checkout main && git pull
yarn make-tag        # v1.0
yarn deploy          # the connector goes along, because the server has none yet
yarn monitor-status
```

Before the domain works, only the last step of `yarn deploy` fails (the check from outside). The version is live on the
server: `make app-status` shows it.

### Release notes that change how to deploy

**The rebuild (the first release with the migrations `20261130000000_baseline` onward).** It cannot upgrade the
databases of an older version: follow **D) The rebuild: start on empty databases** before its first `yarn deploy`.
What changes for whoever runs or uses Pingo:

- **Customers start over:** accounts, devices, API tokens and webhook secrets are created again, and every number is
  paired again. Tell them before.
- **New `.env.prod` keys:** compare with `infra/.env.prod.example` (the env spec fails the build when they drift).
- **S3:** one lifecycle rule, `uploads/` after 7 days (`infra/README.md` › "Media in S3"). The old `instagram/`
  prefix and its rule go.
- **Workers:** the template import runs by itself every 10 min on the worker (at most 4 calls a second to Meta for
  all of them). The API counts its requests in memory and writes them every 10 s: a crash loses up to 10 s.
- **The live stream** (`GET /api/events/live`) needs the proxy as in `infra/README.md` › "Live stream (SSE)": no
  buffering, HTTP/2 to the browser, CORS with credentials, and an eye on `pg_notification_queue_usage()`.
- **Postgres:** the migrations create `pg_trgm` and `btree_gin`; the user of `DATABASE_URL` must own the database.
- **Public API:** a "delete for everyone" (`DELETE …/messages/:id?for=everyone`) answers `202` with a send to follow
  (it was `204`); a retried `Idempotency-Key` after its upload expired (24 h) answers `MEDIA_NOT_FOUND`. The outbound
  webhooks of Instagram comments and mentions (`onComment`, `onMention`) are delivered; `onAlert` is gone (alerts stay
  in the event log, read with `get_updates`).

### Optional: the GitHub runner

Only for `yarn deploy:actions`. Its cutover (`deploy-api.yml`) runs on a self-hosted runner on the server.

1. **Register (once):**
   ```sh
   make runner-setup
   ```
   This installs the `actions/runner` as a systemd service (user `ghrunner`), registers it on `GH_REPO` with
   the `pingo-app` label, **and grants `ghrunner` read access to `.env.prod` and `.env.connector`** (group `ghrunner`, `chmod 640`) —
   the cutover's `docker compose` needs to read both `env_file`s, even when only the API changes.
2. **Verify:** runner shows "Idle" in `Settings → Actions → Runners`.
3. **Repository variable `API_URL`** (`Settings → Secrets and variables → Actions → Variables`): the public API base,
   e.g. `https://api.your-domain.tld`. `deploy-api.yml` reads `vars.API_URL` for the external `/api/health` check and
   aborts in pre-flight (**PRODUCTION UNTOUCHED**) when it is unset. No secret is needed by the workflows beyond the
   automatic `GITHUB_TOKEN` (GHCR push in `build-api.yml`, GHCR pull in `deploy-api.yml`, logged out after the job).
> ⚠️ **The grant is LOST if one of these files is recreated** (a new file inherits `root:root 600`). If you
> recreate `.env.prod` or `.env.connector`, re-run `make runner-setup` (or `chgrp ghrunner .env.prod && chmod 640 .env.prod`). The
> deploy **pre-flight** detects this and aborts with **PRODUCTION UNTOUCHED** + the fix, before touching the
> container — it never boots a container without env.

> 🔒 **Accepted risk (document it):** `ghrunner` is in the `docker` group (needed for `docker compose`), which
> is equivalent to **root on the server** — any job on the runner can read every secret in `.env.prod`, not
> just the ones it needs. The control is keeping the deploy trigger restricted (`workflow_dispatch`, controlled
> repo write access). Future mitigation: rootless Docker or a socket-proxy that limits the runner to
> `pull`/`up`/`logs`.

---

## B) Database backup — dump → object storage, with retention

Logical dump on a schedule → client-side encrypted (`age`) → offsite object storage → keep the most recent
dumps (`daily/`) → dead-man switch. GFS weekly/monthly as the long-term net. Step-by-step and restore commands
in `infra/backup/README.md`.

1. **`age` key** (the PRIVATE one stays OFFSITE, never on the host):
   ```sh
   age-keygen -o backup-age.key    # on YOUR machine; "Public key: age1..." → AGE_RECIPIENT
   ```
   Store `backup-age.key` in a vault (1Password/etc). **Losing it = permanent data loss.**
2. **Object storage:** create the `pingo-backups` bucket + an API token scoped to it with
   **Object Read & Write** → generates an **Access Key ID + Secret Access Key + endpoint**.
   On the server, `rclone config` (or write `/root/.config/rclone/rclone.conf` as **root**):
   type=s3, the access/secret, the endpoint, and **`no_check_bucket = true`**.
   - ⚠️ **`no_check_bucket = true` is required** for a bucket-scoped token — without it rclone tries to
     check/create the bucket and gets a **403**.
   - ✅ Validate with `rclone lsf <remote>:pingo-backups/` (inside the bucket) — **not** `rclone lsd`
     (lists the whole account → 403 on a scoped token).
   - Confirm **egress** from the server to the storage endpoint (if `ufw` is `deny outgoing`, the upload
     fails silently — only the dead-man switch catches it).
3. **Dead-man switch:** create a check at healthchecks.io → copy the ping URL. Set the check period to match
   the schedule + grace.
4. **`/etc/pingo/backup.env`** (on the server): copy from `infra/backup/backup.env.example`, fill in
   `AGE_RECIPIENT` · `HC_PING_URL` · `RCLONE_*` (optional `DAILY_RETENTION_COUNT`), then `chmod 600`.
5. **Activate (from your machine):**
   ```sh
   make backup-setup     # copy the scripts + install/enable the timers
   make backup-now       # run a dump NOW and show the log
   make backup-check     # verify retention
   make backup-status    # scheduled timers + count/latest dumps offsite
   ```
6. **GATE — restore-drill** (a backup never restored is a hypothesis):
   ```sh
   make restore-drill AGE_KEY=/path/backup-age.key
   # downloads the latest dump, decrypts it, and restores into a DISPOSABLE Postgres (does not touch prod)
   ```
   Only consider the backup "active" after the drill passes.

---

## C) WhatsApp connector — day to day

**Where to look:** the device page in the dashboard shows the alert, what to do and the connection history.
Then `make app-status` (is the connector healthy? how many restarts?) and `make logs-connector`.

**E-mails:** with `ALERT_EMAIL_TO` and `RESEND_API_KEY` in `.env.prod`, the API e-mails about each problem below,
about the connector and the database, and when a connection or service is back. A drop waits
`ALERT_DISCONNECTED_MINUTES` (5). When you turn them on, the problems that already exist are told too, one e-mail
each. A database outage is only kept in memory: if the API restarts during it, its end may not be told. If the **API** is down, it cannot e-mail: only an external monitor sees that.

| What you see | What to do |
|---|---|
| "Connecting" again and again | Network or WhatsApp trouble. It backs off and keeps trying by itself. Do not restart it: that does not help. |
| "Open elsewhere" | The same session runs in another place. Find it and stop it, then click Connect. |
| "Unlinked" | WhatsApp or the phone removed the pairing. Pair again. |
| "Temporary ban" | Wait: it comes back by itself at the time shown. Do not pair the number elsewhere meanwhile. Review what was being sent. |
| "Banned" | Nothing to do here: ask for a review in WhatsApp, on the phone. |
| "Needs an update" | Update whatsmeow (below), deploy and replace the connector, then click Connect. The pairing is kept. |
| "Needs attention" | Check the history and the logs before you click Connect. |
| "The phone has been silent" | Open WhatsApp on that phone. It unlinks Pingo after about 14 days without it. |
| The connector container keeps restarting | `make logs-connector`. "Lock" = another connector uses this database (a local one, or an old container): stop that one. Otherwise, check the database (`make db-status`). |

**Update whatsmeow** (pinned in `apps/connector/go.mod`): follow `.claude/patterns/connector.md` §7 — backup
first, then a spare number for at least a day, then the others. Its tables migrate by themselves and never go
back, so after an update an **older connector may not start**: prefer to fix forward.

### Restore and the WhatsApp sessions

A session's keys change with every message. A restored backup brings back **old** keys, and WhatsApp may no
longer accept them: messages fail to decrypt, or the number is unlinked. Two copies of the same session also
fight each other.

1. **Never** start a connector on a restored copy while the real one runs. A drill only checks the data.
2. In a real recovery, stop the connector first (`docker stop pingo-connector`), and then restore.
3. **Before you start it again**, hold the messages that were still in the queue. They would be sent by
   themselves as soon as the number connects, and some of them may have left after the backup:

   ```sql
   UPDATE message m
      SET status = 'UNCERTAIN', updated_at = now()
     FROM device d
    WHERE d.id = m.device_id
      AND d.type = 'WHATSAPP'
      AND m.type = 'OUTBOUND'
      AND m.idempotency_key IS NOT NULL
      AND m.status IN ('PENDING', 'SENDING');
   ```

4. Start it: `docker start pingo-connector`.
5. Test each number with a message in each direction. If one fails, use **Unlink** and pair it again. The
   device, its settings, its tokens and its history stay.
6. Those messages stay `UNCERTAIN` until a late receipt settles them: Pingo never sends them again. Check the
   chats in **Conversations**, and send as a new message only what did not arrive. A message that left after the
   backup is back in its earlier state too.

---

## D) The rebuild: start on empty databases (once)

The rebuild starts from empty databases. It cannot upgrade an older one: on it, `prisma migrate deploy` fails at once,
the new API does not start, and your data stays as it was. Still, **do the reset before its first deploy**: see
"Deployed too early?" below. **The reset erases everything:** accounts, users, devices, messages, API tokens and the
WhatsApp sessions. Afterwards, everybody signs up again, every number is paired again, and every integration needs a
new token and a new webhook secret. There is no data migration and no compatibility with the previous image.

Do it in a quiet hour. No number works from step 3 to step 8.

1. Write down what has to be created again: the names of the devices, their webhook URLs, and who uses each token.
2. `make backup-now`, and check it with `make backup-check`. It is the only way back.
3. Stop everything that uses the database, on the server:
   `docker stop pingo-api pingo-connector; docker stop pingo-worker 2>/dev/null`.
4. On the phones, remove Pingo under **Linked devices**. The keys are about to be erased, and it would stay listed there.
5. Run `make host-setup`, which starts the database and both Redis. Check that nothing else is connected
   (`SELECT application_name, client_addr FROM pg_stat_activity WHERE datname = current_database()`). Then empty the
   database, the sessions included:

   ```sql
   DROP SCHEMA IF EXISTS whatsmeow CASCADE;
   DROP SCHEMA public CASCADE;
   CREATE SCHEMA public;
   ```

   The user of `DATABASE_URL` must **own the database**: the migrations create the extensions `pg_trgm` and
   `btree_gin`, and the schema `whatsmeow` belongs to the connector, which creates and migrates it at start (Prisma never
   touches it).

   Empty both Redis too: the cache still has the old sessions and tokens, and the queues point at rows that are gone:
   `docker exec pingo-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" FLUSHALL'`, and the same on `pingo-redis-queue`.
6. **S3:** delete the old objects (the bucket is not in the dump) and set the lifecycle rule of `infra/README.md` ›
   "Media in S3". Remove the old rule on `instagram/`.
7. Add the new variables to `.env.prod` on the server (`infra/.env.prod.example` has all of them). Deploy **with the
   connector**: `yarn deploy`, and answer yes. The order is fixed: the API applies the migrations
   (`prisma migrate deploy`) and starts, then the worker, then the connector.
8. Check `/api/health`, `make db-status` and `make app-status`. Sign up, create the devices and pair the numbers.

**To go back:** stop the three containers, restore the dump of step 2, and deploy the previous version with its
connector. Read "Restore and the WhatsApp sessions" first: the phones will need to be paired again anyway.

**Deployed too early?** The failed attempt leaves a row in `_prisma_migrations` without `finished_at`. Because of it,
no version starts, not even the previous one (`P3009`), and `yarn rollback` fails too. Either do the reset now, or
clear that row (`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NULL` names it) and go back:

```sql
DELETE FROM _prisma_migrations WHERE migration_name = '<the one above>' AND finished_at IS NULL;
```

On your computer, `yarn docker:reset` empties the local database.

---

## E) WhatsApp Official (Meta)

### Turn it on

1. In [Meta's console](https://developers.facebook.com/apps), use **one** app for the whole Pingo, with the WhatsApp
   product and in **Live** mode: in Dev mode, some webhooks never arrive.
2. Set `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `OFFICIAL_CREDENTIALS_KEY`, `API_PUBLIC_URL` and
   `WHATSAPP_OFFICIAL_ENABLED=true` in `.env.prod`. Keep the key in your vault, away from the backups. Deploy.
3. In Cloudflare, add a rule that skips the WAF, the bot checks and the rate limits for
   `/api/webhooks/whatsapp-official`. Nobody answers a challenge there, and the API checks the signature. If strangers
   ever fill that route (Meta gets `503` and its messages arrive late), block their addresses in Cloudflare.
4. In the console, under **WhatsApp > Configuration**, paste the URL and the verify token, and subscribe to the fields.
   The dashboard shows all of them when you add an official device.
5. Create the Facebook Login for Business configuration of `DEPLOY.md` › "Meta app configuration" and set
   `META_WHATSAPP_SIGNUP_CONFIG_ID`. The number must already be registered in the Cloud API.
6. Add the device in the dashboard, with **Log in with Facebook**: it is the only way to connect one. It stays in "waiting for the first webhook" until somebody writes to the number.
   If that does not change, check steps 1, 3 and 4.

### Day to day

| What you see | What to do |
|---|---|
| "The token does not work any more" | Log in with Facebook again on the device page. It applies to every number of that account. What failed is not sent again. |
| "Meta blocked the sends" | See the account, the number and the payment method in the WhatsApp Manager. Then press "Verificar agora" on the device page: nothing checks it by the clock. |
| A message "not confirmed" | Meta did not answer, so nobody knows whether it left. Pingo never sends it again: a later status settles it. Check with the person before you write it again. |
| A failed message | Its bubble says why, with Meta's code when Pingo does not know the reason. |
| "(code N)" in a message | Meta has a new code. Add it to `packages/shared-types/src/meta-errors.ts`, with its reason. |
| "Already in use" for an account that is the customer's | Whoever registers a WABA first with a valid token owns it here, and a token does not prove who the real owner is. Confirm it with Meta's Business Manager. Then whoever has it deletes its devices in the dashboard, which frees the WABA (and deletes their chats), and the real owner registers it. Never move a row in the database. |
| A registration without an answer | The device may exist, and nobody saw its webhook secret. If it is in the list, delete it and register it again. |

**Rotate the app secret:** Meta signs with the new one at once, so put it in `.env.prod` and restart the API and the
worker right away. The webhooks that were refused meanwhile come back by themselves, for up to 7 days.

**Rotate `OFFICIAL_CREDENTIALS_KEY`:** every stored token becomes unreadable. Each account needs its token again, on the
device page.

**Change the Graph API version** (`META_GRAPH_API_VERSION`): a version works for about two years. Read Meta's changelog,
try the new one with a test number (send, receive, media, templates), and only then change it.

---

## E2) Instagram (Meta)

It uses the same Meta app, secret and verify token as the official WhatsApp, and its own webhook URL.

### Turn it on

1. In the same app, add the use cases and create the Facebook Login for Business configuration of `DEPLOY.md` ›
   "Meta app configuration", and set `META_INSTAGRAM_SIGNUP_CONFIG_ID`.
2. Set `INSTAGRAM_ENABLED=true` in `.env.prod` (the four Meta values of section E are required too). Deploy.
3. In Cloudflare, the same rule as the official webhook, for `/api/webhooks/instagram`.
4. Under **Configure webhooks**, paste `https://<api>/api/webhooks/instagram` and the verify token, and subscribe to
   `messages`, `message_edit`, `message_reactions`, `comments`, `live_comments` and `mentions`. The dashboard shows them
   when you add an Instagram device. The URL of the official WhatsApp does not read Instagram: its events would only go
   to the dead letters.
5. **Publish the app.** Meta sends no webhook to an app that is not live. Until App Review, it only sends the ones of
   people with a role on the app (admin, developer, tester, Instagram Tester), and a reply to anybody else is refused
   (`app_review_required`). Customers who are strangers to the app need **Advanced Access** to the three permissions,
   which needs **Business Verification** and App Review (a video of the flow, a privacy policy and a data deletion URL).
6. Add the device in the dashboard, with **Log in with Facebook**: it is the only way to connect one, and the account
   must be linked to a Facebook Page that the person administers and ticks in Meta's window. It stays in "waiting for the first
   webhook" until somebody writes to the account. On the account, **Allow access to messages** must be on (Instagram app >
   Settings > Messages > Connected tools).
7. An image sent from the dashboard is an upload (`POST /media`, under `uploads/` in the bucket), and Meta fetches it by
   a signed link. The lifecycle rule of `infra/README.md` › "Media in S3" covers it. Without the bucket, only images by
   URL can be sent (API and MCP).

### Day to day

| What you see | What to do |
|---|---|
| "The Instagram token does not work any more" | Log in with Facebook again on the device page. Pingo renews the token every night from 10 days before its end; its access to data ends about 90 days after the login, and only a new login extends that. |
| "The login does not reach the Facebook Page" | The account has no Page, or the Page was not ticked in Meta's window. Link one (or tick it) and log in again: without the Page, Meta never calls about the account. |
| "Instagram blocked the messages of this account" | Usually "Allow access to messages" was turned off on the account. Turn it on; the next send that works brings the device back. |
| Comments and DMs from the team arrive, the customers' do not | The app is not live, or it has no Advanced Access yet (step 5). |
| DMs never arrive, even from the team, and comments do | Meta's known limitation: an account linked to a Facebook Page may need that Page in the login, with `pages_show_list`. |
| The log says "an item of an Instagram webhook cannot be read" | Meta sent a shape that Pingo does not know: the line names the field. Meta got its 200 and will not send it again: fix the reader. |
| A comment answer "not confirmed" | Meta did not answer. Pingo never posts it again: look at the post before you answer again. |
| Where are the comments and mentions? | In the inbox, in the chat of who wrote them (there is no comments page): it is found by @username. Somebody who never wrote in a direct message has a chat with only the @username, which cannot be sent to; it joins their direct-message chat as soon as Pingo learns the username there (their first message, or our private answer). |
| A comment or a share shows "Meta no longer shows this picture" | Normal for a story that expired, or a post Meta does not show to the account. The text and the link to the post stay. |
| A comment or a mention that is nowhere | Meta did not say who wrote it (no `from.username`), or refused the details of a mention. Without an author there is no chat to show it in and nothing to answer, so it is not kept: every interaction of the API and MCP (`instagram_interactions`) is a message of a chat. If Meta tells it again with the author, it is kept then. |

**Roll back** below the version that added Instagram only with no Instagram device left: the older code cannot read
a device or a chat of that type. Delete them in the dashboard first, or roll forward instead.

---

## F) Queues and dead letters

The work is in Postgres, and the Redis of the queues only wakes the workers. **With that Redis down, or even empty,
nothing is lost:** a sweep adds what waits, up to 5000 items per queue every 15 seconds. With no worker running, the
work waits too.

**E-mails:** the Redis of the queues is down, a queue has no worker or has been late for 5 minutes, and dead letters
(again every day, while there are any). `/api/health` shows how many dead letters there are; `make dlq-list` shows which.

```bash
make dlq-list                       # what failed and why; QUEUE=… and KIND=… narrow it
make dlq-redrive QUEUE=… KIND=…     # process them again, after you fix the cause; or ID=…, or ALL=1
make dlq-discard ID=… NOTE=reason   # give up on one
make logs-worker
```

Redriving is safe to repeat, and never sends a message twice: the sends that nobody can confirm are not here. An item
closes by itself when it works. The ones that are over are purged after 30 days. One whose data was already purged becomes
discarded.

Discarding a customer's webhook, or a chat with messages to send, only closes the item. The work stays, and is tried
again until it works or expires: turn the URL off, or delete the device, to stop it.

**After a long stop** (Redis or the workers down for hours), what waited for too long is here as `stuck`, even though
nothing is wrong with it: redrive it (`make dlq-redrive KIND=stuck QUEUE=…`).

**Late queue?** Check `make logs-worker` first. If it is just slow, raise its concurrency
(`QUEUE_CONCURRENCY=official-message-send=16`) or run another worker. Every process uses up to `DATABASE_POOL_MAX`
connections (20), and Postgres accepts 100 for all of them, the connector included.

**Load test**, only on your computer: `scripts/load-official-webhooks.mjs` explains how to run it.

---

## G) Read the content of a message

The messages are stored in clear (the rebuild starts on empty databases, so there is nothing to convert: the
connector's `convert-content` only matters for a dump of a version older than the rebuild).

`content` and `raw` are JSON in text columns:

```sql
SELECT occurred_at, type, content::jsonb ->> 'text' AS text FROM message WHERE content LIKE '{%' ORDER BY occurred_at DESC LIMIT 50;
```

A row with the character `\u0000` makes this cast fail. Add `AND content NOT LIKE '%\u0000%'`, and read that row as text.
A `raw` that starts with `pb:` has the exact bytes of a message that JSON could not represent. Its `content` is still JSON.

---

## Still pending (outside this runbook — see the backlog in `.claude/skills/devops/reference.md`)

- External uptime monitor — **GATE** before real traffic.
- Edge access control on internal surfaces · rotate secrets.
- PITR (tier 2, pgBackRest) — enable when the data justifies it · media versioning/lifecycle in S3.
