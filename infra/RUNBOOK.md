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

## Still pending (outside this runbook — see the backlog in `.claude/skills/devops/reference.md`)

- External uptime monitor — **GATE** before real traffic.
- `ufw` hardening (80/443 only from the edge) · edge access control on internal surfaces · rotate secrets.
- PITR (tier 2, pgBackRest) — enable when the data justifies it · media versioning/lifecycle in S3.
