-- Stage 4 of the simpler inbox: `message` is the send queue of the three
-- channels. A message that Pingo sends is a row from the moment it is accepted
-- (PENDING): the connector claims the rows of the QR code devices, and a send
-- to Meta is settled by the request that made it. The three outbox tables go
-- away, with what was still in them: the databases are recreated for this
-- rebuild, so no queued send is carried over.

-- A "delete for everyone" that Pingo sends has a row too, as a sent reaction
-- already had on the official channel: it only carries its send. The value is
-- not used below but in function bodies, which are read when they first run.
ALTER TYPE "message_content_type" ADD VALUE 'revoke';

-- Prisma does not run a migration in one transaction by itself.
BEGIN;

-- ── The queue columns ──────────────────────────────────────────────────────
-- `outgoing` is what to send, never `raw`: the connector answers a retry with
-- `raw`, which must be WhatsApp's protobuf or nothing. `send_after`,
-- `expires_at`, `attempts` and `is_first_contact` are of the QR code only.
-- `media_upload_id` lives until the files move into `message` (stage 5).
ALTER TABLE "message"
  ADD COLUMN "outgoing" TEXT,
  ADD COLUMN "idempotency_key" TEXT,
  ADD COLUMN "request_hash" TEXT,
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "send_after" TIMESTAMP(3),
  ADD COLUMN "expires_at" TIMESTAMP(3),
  ADD COLUMN "is_first_contact" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "media_upload_id" TEXT;

-- The guard against a double send by the caller. NULLs are distinct, so the
-- received messages are not touched by it.
CREATE UNIQUE INDEX "message_device_id_idempotency_key_key" ON "message"("device_id", "idempotency_key");

-- ── Hand-written: what Prisma cannot model ─────────────────────────────────

-- The sends that still wait: the connector's claim, and the order of a chat.
CREATE INDEX "message_open_idx" ON "message" ("device_id", "chat_id", "created_at", "id") WHERE "status" IN ('PENDING', 'SENDING');

-- The people a number wrote to first, for its daily limit.
CREATE INDEX "message_first_contact_idx" ON "message" ("device_id", "created_at") WHERE "is_first_contact";

-- ── The outboxes ───────────────────────────────────────────────────────────
DROP TABLE "outbox_message";
DROP TABLE "whatsapp_official_outbox";
DROP TABLE "instagram_outbox";
DROP TYPE "outbox_message_type";
DROP TYPE "outbox_source";
DELETE FROM "maintenance_task" WHERE "name" IN ('outbox', 'officialOutbox', 'instagramOutbox');

-- ── A row that only carries a send is no message ───────────────────────────
-- As in 20261205100000_official_reaction_rows, for a `revoke` too: never the
-- preview of its chat. (It is outbound, so it was never unread.)
CREATE OR REPLACE FUNCTION "message_sync_chat"() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
  "was_unread" integer := 0;
  "is_unread" integer := 0;
  "moved" boolean := TG_OP = 'DELETE';
BEGIN
  IF TG_OP <> 'INSERT' THEN
    "was_unread" := "message_is_unread"(OLD)::integer;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    "is_unread" := "message_is_unread"(NEW)::integer;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    "moved" := OLD."chat_id" <> NEW."chat_id";
  END IF;

  -- A new message, a new state, or a message that moved to another chat. The
  -- same message passes the comparison, so its new state is copied. A
  -- reaction or a revoke is never the preview.
  IF TG_OP <> 'DELETE' AND NEW."content_type" NOT IN ('reaction', 'revoke') THEN
    UPDATE "chat"
    SET "last_message" = "message_snapshot"(NEW)
    WHERE "id" = NEW."chat_id"
      AND ("last_message" IS NULL
        OR ("last_message"->>'occurredAt', "last_message"->>'id')
          <= (to_char(NEW."occurred_at", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), NEW."id"))
      AND "last_message" IS DISTINCT FROM "message_snapshot"(NEW);
  END IF;

  IF "moved" THEN
    IF "is_unread" > 0 THEN
      UPDATE "chat" SET "unread_count" = "unread_count" + 1 WHERE "id" = NEW."chat_id";
    END IF;
    IF "was_unread" > 0 THEN
      UPDATE "chat" SET "unread_count" = GREATEST("unread_count" - 1, 0) WHERE "id" = OLD."chat_id";
    END IF;
  ELSIF "is_unread" <> "was_unread" THEN
    UPDATE "chat"
    SET "unread_count" = GREATEST("unread_count" + "is_unread" - "was_unread", 0)
    WHERE "id" = NEW."chat_id";
  END IF;

  -- The newest one left its chat: the newest of the others takes its place.
  IF "moved" THEN
    -- The lock comes first, in its own statement: the next one then sees a
    -- message that was saved while this one waited.
    PERFORM 1 FROM "chat"
    WHERE "id" = OLD."chat_id" AND "last_message"->>'id' = OLD."id"
    FOR UPDATE;

    IF FOUND THEN
      UPDATE "chat"
      SET "last_message" = (
        SELECT "message_snapshot"(m)
        FROM "message" m
        WHERE m."chat_id" = OLD."chat_id"
          AND m."content_type" NOT IN ('reaction', 'revoke')
        ORDER BY m."occurred_at" DESC, m."id" DESC
        LIMIT 1
      )
      WHERE "id" = OLD."chat_id";
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- Nor does the dashboard's live stream hear it. As in
-- 20261212100000_device_profile_and_live_direction but for the first IF.
CREATE OR REPLACE FUNCTION message_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.content_type IN ('reaction', 'revoke') THEN
    RETURN NULL;
  END IF;
  IF current_setting('pingo.history_import', true) = 'on' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_notify('live_events', json_strip_nulls(json_build_object(
      'a', NEW.account_id, 't', 'message.created', 'd', NEW.device_id,
      'c', NEW.chat_id, 'm', NEW.id,
      'r', CASE NEW.type WHEN 'INBOUND' THEN 'in' ELSE 'out' END
    ))::text);
  ELSE
    PERFORM live_event(
      NEW.account_id, 'message.updated', NEW.device_id, NEW.chat_id, NEW.id);
  END IF;
  RETURN NULL;
END $$;

-- ── The file of a send ─────────────────────────────────────────────────────
-- As in 20261203120510_media_uploads, but the upload is on the message itself
-- (it was read from `outbox_message`).
CREATE OR REPLACE FUNCTION message_media_create() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
BEGIN
  INSERT INTO message_media
    (id, account_id, device_id, message_id, status, mime_type, size_bytes,
     upload_id)
  VALUES (
    gen_random_uuid()::text, NEW.account_id, NEW.device_id, NEW.id,
    CASE
      WHEN NEW.content_type = 'mention'
        AND position('"story_mention"' IN NEW.content) > 0
      THEN 'NOT_STORED'::media_status
      ELSE 'PENDING'::media_status
    END,
    NEW.media_mime_type, NEW.media_size, NEW.media_upload_id)
  ON CONFLICT (message_id) DO NOTHING;
  RETURN NULL;
END $$;

COMMIT;
