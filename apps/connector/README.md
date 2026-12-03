# Pingo connector

The service that keeps the WhatsApp numbers connected. It is the **only** part of Pingo that talks to
WhatsApp: it owns the sockets, the session keys and the sending. The API asks for things and reads
the results through Postgres, so restarting the API never drops a connection.

**Stack:** Go · [whatsmeow](https://github.com/tulir/whatsmeow) (pinned) · pgx · Postgres 15.

Rules, design and how to update whatsmeow: [`.claude/patterns/connector.md`](../../.claude/patterns/connector.md).
Production: [`DEPLOY.md`](../../DEPLOY.md). When a number is offline: [`infra/RUNBOOK.md`](../../infra/RUNBOOK.md).

## Run it

You need Go 1.27 or newer (`brew install go`). From the repo root:

```bash
yarn dev             # everything, the connector included
yarn connector:up    # only the connector, in the foreground
yarn connector:down  # stops it and lets it close its sessions
```

It reads `apps/api/.env`, so it always agrees with the API. It needs the migrations applied
(`yarn db:prepare`). Only **one** connector can use a database: a second one waits 40 seconds, says so
and exits. Keep
that in mind when you run Pingo from two checkouts, because they share the local database.

## Settings

| Variable | Default | |
|---|---|---|
| `DATABASE_URL` | required | the same as the API's, and a direct connection: no PgBouncer in transaction mode |
| `CONNECTOR_TOKEN` | required | the same as the API's, with at least 32 characters |
| `CONNECTOR_ADDRESS` | `127.0.0.1:4455` | where it listens. **Never make it public** |
| `LOG_LEVEL` | `info` | |
| `SEND_GAP_MIN_MS` / `SEND_GAP_MAX_MS` | `2000` / `6000` | random gap between the messages of a number |
| `SEND_MAX_PER_MINUTE` | `12` | ceiling of messages per number |
| `SEND_TYPING` | `false` | shows "typing…" before a text |
| `WATCHDOG_SILENCE_MINUTES` | `240` | reopens a connection with no activity for this long |
| `PHONE_INACTIVE_ALERT_DAYS` | `10` | webhook and event when the main phone is silent (WhatsApp unlinks after about 14 days). The dashboard always uses 10 |
| `OUTREACH_PAUSE_HOURS` | `24` | pause of first contacts after WhatsApp refuses one |

## Convert the old content

Messages used to be stored encrypted, and are now in clear. `connector convert-content` counts what is still encrypted,
and adding `--apply` converts it. It needs `DATABASE_URL` and `MESSAGE_ENCRYPTION_KEY` (the key of back then, which is
the API's), and refuses to run next to a connector. The rebuild starts production on empty databases, so there is
nothing to convert there; it remains for a dump of an older version ("G) Read the content of a message", in
`infra/RUNBOOK.md`).

On your computer, **do this before the first `yarn dev` with this version**. That command would also start the API and
the connector, which fail the encrypted messages that are still queued. From the repo root:

1. Stop the API and the connector: `yarn connector:down`, and stop whatever uses the port `4444`.
2. Apply the migration: `yarn db:prepare`.
3. Count, convert, and count again, which must give zero:

```bash
node scripts/connector-dev.mjs convert-content
node scripts/connector-dev.mjs convert-content --apply
```

## Code

```
cmd/connector      starts everything, and stops it on SIGTERM without logging out; also `convert-content`
internal/policy    what to do after each disconnect, and the reconnection backoff (no I/O)
internal/session   one supervisor per number: connect, pair, reconnect, save what arrives
internal/outbox    sends the queued messages: pace, media download, what each error means
internal/db        all the SQL, the events and the single-connector lock
internal/wa        turns WhatsApp's types into ours
internal/crypt     opens the content that was stored encrypted, only for `convert-content`
internal/httpapi   the internal API, used only by Pingo's API
```

## Tests

```bash
go test ./...        # from apps/connector: decisions, parsing, the raw format, the download guard
```

The session and database tests also need a Postgres. Use a **disposable** one, because they write to
it. From the repo root:

```bash
docker run -d --rm --name pingo-connector-test -p 127.0.0.1:5499:5432 -e POSTGRES_PASSWORD=test postgres:15-alpine
export CONNECTOR_TEST_DATABASE_URL='postgresql://postgres:test@127.0.0.1:5499/postgres?schema=public'

# once it accepts connections (a few seconds)
DATABASE_URL="$CONNECTOR_TEST_DATABASE_URL" yarn workspace @pingo/api prisma migrate deploy
(cd apps/connector && go test -race -count=1 -p 1 ./...)

docker stop pingo-connector-test   # deletes it
```

No test connects to WhatsApp.
