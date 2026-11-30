# Activation runbook (one-time) — Deploy + Backup

Operational checklist to make **one-click deploy** and **database backup** fully functional in production.
The artifacts are already in the repo; what's left is the **secret/registration setup** (outside the repo,
done by the operator). Full detail: `.claude/skills/devops/reference.md` · backup: `infra/backup/README.md`.

> Recommended order: **0) targets** → **A) deploy runner** → **B) database backup**. All steps are idempotent
> (re-running is safe). Both hosts keep the repo checkout at **`/opt/pingo/app`** — the scripts default to it
> (a host with another checkout path needs `APP_DIR=` / `DATA_DIR=` overrides).

---

## 0) Targets — `infra/deploy.env` (your machine)

```sh
cp infra/deploy.env.example infra/deploy.env   # gitignored
# fill: API_URL · APP_HOST · DATA_HOST · GH_REPO (owner/name) · optional WEB_URL / SITE_URL / SSH_USER / IMAGE
```

The same file feeds `yarn deploy|rollback|monitor-status` and every `make` target; a variable exported in the
shell (or `make VAR=…`) wins over it. A target whose host is unset fails before any SSH.

---

## A) Deploy — register the self-hosted runner (APP host)

The cutover in `deploy-api.yml` runs on a self-hosted runner on the APP host (no inbound SSH). Without it,
the deploy via Actions fails fast with **"PRODUCTION UNTOUCHED"** and the fallback is `make deploy-direct TAG=…`.

1. **Pre:** `gh auth login` (on your machine) + SSH root on the APP host + the production env in place:
   `/opt/pingo/app/infra/.env.prod`, copied from `infra/.env.prod.example` with every `<PLACEHOLDER>` filled
   (`WHATSAPP_ENABLED=true`), and `/opt/pingo/app/infra/.env.connector`, copied from
   `infra/.env.connector.example`. `DATABASE_URL`, `CONNECTOR_TOKEN` and `MESSAGE_ENCRYPTION_KEY` are the
   **same** in both. Store `MESSAGE_ENCRYPTION_KEY` in a vault too, away from the database backups:
   **losing it makes the stored and queued messages unreadable.**
2. **Register (once):**
   ```sh
   make runner-setup
   ```
   This installs the `actions/runner` as a systemd service (user `ghrunner`), registers it on `GH_REPO` with
   the `pingo-app` label, **and grants `ghrunner` read access to `.env.prod` and `.env.connector`** (group `ghrunner`, `chmod 640`) —
   the cutover's `docker compose` needs to read both `env_file`s, even when only the API changes.
3. **Verify:** runner shows "Idle" in `Settings → Actions → Runners`.
4. **Repository variable `API_URL`** (`Settings → Secrets and variables → Actions → Variables`): the public API base,
   e.g. `https://api.your-domain.tld`. `deploy-api.yml` reads `vars.API_URL` for the external `/api/health` check and
   aborts in pre-flight (**PRODUCTION UNTOUCHED**) when it is unset. No secret is needed by the workflows beyond the
   automatic `GITHUB_TOKEN` (GHCR push in `build-api.yml`, GHCR pull in `deploy-api.yml`, logged out after the job).
5. **Edge:** Caddy needs `API_DOMAIN` (export it or put it in `/opt/pingo/app/infra/app/.env`) and the origin
   certificate in `/etc/caddy/certs/`; then `docker compose -f docker-compose.caddy.yml up -d` in `infra/app`.
6. **Test deploy:** `yarn deploy`, answering **replace** for the connector (it does not exist yet) → should end in **✅ confirmed** (then `yarn monitor-status` confirms everything is up).

> ⚠️ **The grant is LOST if one of these files is recreated** (a new file inherits `root:root 600`). If you
> recreate `.env.prod` or `.env.connector`, re-run `make runner-setup` (or `chgrp ghrunner .env.prod && chmod 640 .env.prod`). The
> deploy **pre-flight** detects this and aborts with **PRODUCTION UNTOUCHED** + the fix, before touching the
> container — it never boots a container without env.

> 🔒 **Accepted risk (document it):** `ghrunner` is in the `docker` group (needed for `docker compose`), which
> is equivalent to **root on the APP host** — any job on the runner can read every secret in `.env.prod`, not
> just the ones it needs. The control is keeping the deploy trigger restricted (`workflow_dispatch`, controlled
> repo write access). Future mitigation: rootless Docker or a socket-proxy that limits the runner to
> `pull`/`up`/`logs`.

---

## B) Database backup (DATA host) — dump → object storage, with retention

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
   On the DATA host, `rclone config` (or write `/root/.config/rclone/rclone.conf` as **root**):
   type=s3, the access/secret, the endpoint, and **`no_check_bucket = true`**.
   - ⚠️ **`no_check_bucket = true` is required** for a bucket-scoped token — without it rclone tries to
     check/create the bucket and gets a **403**.
   - ✅ Validate with `rclone lsf <remote>:pingo-backups/` (inside the bucket) — **not** `rclone lsd`
     (lists the whole account → 403 on a scoped token).
   - Confirm **egress** from the DATA host to the storage endpoint (if `ufw` is `deny outgoing`, the upload
     fails silently — only the dead-man switch catches it).
3. **Dead-man switch:** create a check at healthchecks.io → copy the ping URL. Set the check period to match
   the schedule + grace.
4. **`/etc/pingo/backup.env`** (on the DATA host): copy from `infra/backup/backup.env.example`, fill in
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
| The connector container keeps restarting | `make logs-connector`. "Lock" = another connector uses this database (a local one, or an old container): stop that one. Otherwise, check the database and the tunnel. |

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
   UPDATE outbox_message
      SET status = 'UNCERTAIN', failure_reason = 'restored_backup', updated_at = now()
    WHERE status IN ('PENDING', 'SENDING');
   ```

4. Start it: `docker start pingo-connector`.
5. Test each number with a message in each direction. If one fails, use **Unlink** and pair it again. The
   device, its settings, its tokens and its history stay.
6. Review those messages in **Approvals**, and resend only what did not arrive. The same goes for anything
   else there: a message that left after the backup is back in its earlier state.

---

## D) Reset the database (once, for the official WhatsApp)

This version starts from an empty database. It cannot upgrade an older one: on it, `prisma migrate deploy` fails at
once, the new API does not start, and your data stays as it was. Still, **do the reset before the first deploy of this
version**: see "Deployed too early?" below. **The reset erases everything:** accounts, users,
devices, messages, API tokens and the WhatsApp sessions. Afterwards, everybody signs up again, every number is paired
again, and every integration needs a new token and a new webhook secret.

Do it in a quiet hour. No number works from step 3 to step 7.

1. Write down what has to be created again: the names of the devices, their webhook URLs, and who uses each token.
2. `make backup-now`, and check it with `make backup-check`. It is the only way back.
3. Stop everything that uses the database, on the APP host:
   `docker stop pingo-api pingo-connector; docker stop pingo-worker 2>/dev/null`.
4. On the phones, remove Pingo under **Linked devices**. The keys are about to be erased, and it would stay listed there.
5. On the DATA host, add `QUEUE_REDIS_PASSWORD` to `infra/data/.env` (`openssl rand -hex 32`). Update the checkout and
   run `docker compose -f docker-compose.data.yml up -d`. Check that nothing else is connected
   (`SELECT application_name, client_addr FROM pg_stat_activity WHERE datname = current_database()`). Then empty the
   database, the sessions included:

   ```sql
   DROP SCHEMA IF EXISTS whatsmeow CASCADE;
   DROP SCHEMA public CASCADE;
   CREATE SCHEMA public;
   ```

   Empty the Redis of the cache too, because it still has the old sessions and tokens:
   `docker exec pingo-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" FLUSHALL'`.
6. On the APP host, update the checkout and add the new variables to `.env.prod` (`infra/.env.prod.example` has all of
   them). Deploy **with the connector**: `yarn deploy`, and answer yes. The API applies the migration, and then the
   worker and the connector start.
7. Check `/api/health`, `make db-status` and `make app-status`. Sign up, create the devices and pair the numbers.

**To go back:** stop the three containers, restore the dump of step 2, and deploy the previous version with its
connector. Read "Restore and the WhatsApp sessions" first: the phones will need to be paired again anyway.

**Deployed too early?** The failed attempt leaves a row in `_prisma_migrations`. Because of it, no version starts, not
even the previous one (`P3009`), and `yarn rollback` fails too. Either do the reset now, or clear the row and go back:

```sql
DELETE FROM _prisma_migrations WHERE migration_name LIKE '20261130%' AND finished_at IS NULL;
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
5. Create a **System User** token in that app, with `whatsapp_business_management` and `whatsapp_business_messaging`,
   and give the user access to the WhatsApp account. The number must already be registered in the Cloud API.
6. Add the device in the dashboard. It stays in "waiting for the first webhook" until somebody writes to the number.
   If that does not change, check steps 1, 3 and 4.

### Day to day

| What you see | What to do |
|---|---|
| "The token does not work any more" | Create another one in the same app, and replace it on the device page. It applies to every number of that account. What failed is not sent again. |
| "Meta blocked the sends" | See the account, the number and the payment method in the WhatsApp Manager. Pingo checks again every 15 minutes. |
| A message "not confirmed" | Meta did not answer, so nobody knows whether it left. Pingo never sends it again: a later status settles it. Check with the person before you write it again. |
| A failed message | Its bubble says why. The technical details have Meta's code. |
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
closes by itself when it works. The ones that are over are purged after 30 days. One whose data was already purged (30
days for a webhook of Meta's) becomes discarded.

Discarding a customer's webhook, or a chat with messages to send, only closes the item. The work stays, and is tried
again until it works or expires: turn the URL off, or delete the device, to stop it.

**After a long stop** (Redis or the workers down for hours), what waited for too long is here as `stuck`, even though
nothing is wrong with it: redrive it (`make dlq-redrive KIND=stuck QUEUE=…`).

**Late queue?** Check `make logs-worker` first. If it is just slow, raise its concurrency
(`QUEUE_CONCURRENCY=official-webhook-process=16`) or run another worker. Every process uses up to `DATABASE_POOL_MAX`
connections (20), and Postgres accepts 100 for all of them, the connector included.

**Load test**, only on your computer: `scripts/load-official-webhooks.mjs` explains how to run it.

---

## Still pending (outside this runbook — see the backlog in `.claude/skills/devops/reference.md`)

- External uptime monitor — **GATE** before real traffic.
- `ufw` hardening (80/443 only from the edge) · edge access control on internal surfaces · rotate secrets.
- PITR (tier 2, pgBackRest) — enable when the data justifies it · media versioning/lifecycle in S3.
