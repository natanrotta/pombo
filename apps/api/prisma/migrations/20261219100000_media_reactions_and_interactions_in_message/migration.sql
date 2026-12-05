-- Stage 5 of the simpler inbox: the file of a message, a reaction and an
-- Instagram comment or mention are all in `message`. Seven tables go away,
-- with the triggers that fed them. The databases are recreated for this
-- rebuild: only where a file is stored is carried over, so no file is orphaned.

-- Prisma does not run a migration in one transaction by itself.
BEGIN;

-- ── The file of a message ──────────────────────────────────────────────────
-- Whoever inserts a message with media says where its file stands
-- (`media_status`), and the API's media loop copies it to the storage: it
-- polls `media_next_at`, counts `media_attempts` and gives up after five.
-- `media_upload_id` goes: a send of an upload has its own copy from the start.
ALTER TABLE "message"
  DROP COLUMN "media_upload_id",
  ADD COLUMN "media_status" "media_status",
  ADD COLUMN "media_key" TEXT,
  ADD COLUMN "media_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "media_next_at" TIMESTAMP(3),
  -- Only in a `reaction` row: the provider's id of the message it reacts to.
  ADD COLUMN "target_wa_message_id" TEXT;

UPDATE "message" m
SET "media_status" = mm."status", "media_key" = mm."storage_key"
FROM "message_media" mm
WHERE mm."message_id" = m."id";

-- ── Hand-written: what Prisma cannot model ─────────────────────────────────

-- The files still to copy, by when they may be tried.
CREATE INDEX "message_media_pending_idx" ON "message" ("media_next_at") WHERE "media_status" = 'PENDING';

-- The files of deleted messages, which the media loop removes.
CREATE INDEX "message_media_gone_idx" ON "message" ("id") WHERE "deleted_at" IS NOT NULL AND "media_key" IS NOT NULL;

-- Whether a file still belongs to a message (a message sent again shares the
-- file of the one that failed).
CREATE INDEX "message_media_key_idx" ON "message" ("media_key") WHERE "media_key" IS NOT NULL;

-- The reactions to the messages of a page.
CREATE INDEX "message_reaction_idx" ON "message" ("chat_id", "target_wa_message_id") WHERE "content_type" = 'reaction';

-- The comments and mentions of a device, newest first.
CREATE INDEX "message_post_idx" ON "message" ("device_id", "occurred_at", "id") WHERE "content_type" IN ('comment', 'mention');

-- ── What wrote and cleaned the tables that go ──────────────────────────────
DROP TRIGGER "message_media_create" ON "message";
DROP TRIGGER "message_media_create_late" ON "message";
DROP TRIGGER "message_media_revoke" ON "message";
DROP TRIGGER "chat_avatar_forget" ON "chat";
DROP TRIGGER "chat_avatar_forget_replaced" ON "chat";
DROP TRIGGER "device_avatar_forget" ON "device";
DROP TRIGGER "device_avatar_forget_replaced" ON "device";

-- ── The tables (their own triggers go with them) ───────────────────────────
DROP TABLE "instagram_interaction_reply";
DROP TABLE "instagram_interaction";
DROP TABLE "message_reaction";
DROP TABLE "message_media";
DROP TABLE "media_upload";
DROP TABLE "stored_file_deletion";
DROP TABLE "whatsapp_official_media";
DROP TYPE "instagram_interaction_kind";
DROP TYPE "instagram_reply_kind";

DROP FUNCTION "message_media_create"();
DROP FUNCTION "message_media_revoke"();
DROP FUNCTION "message_media_live"();
DROP FUNCTION "message_reaction_live"();
DROP FUNCTION "message_reaction_gone_live"();
DROP FUNCTION "stored_file_forget"();

DELETE FROM "maintenance_task" WHERE "name" IN ('officialMedia', 'mediaUploads', 'storedFiles');

-- ── The dashboard's live stream ────────────────────────────────────────────
-- As in 20261218100000_message_is_the_send_queue, and now also what the
-- dropped tables told: a `reaction` row is a `message.reaction` of the message
-- it reacts to (when it arrives, and when a send of ours is settled: only
-- then does it count), and a file that changes state is a `media.updated`.
CREATE OR REPLACE FUNCTION message_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.content_type = 'revoke' THEN
    RETURN NULL;
  END IF;
  IF current_setting('pingo.history_import', true) = 'on' THEN
    RETURN NULL;
  END IF;
  IF NEW.content_type = 'reaction' THEN
    IF TG_OP = 'INSERT'
      OR OLD.status IS DISTINCT FROM NEW.status
      OR OLD.content IS DISTINCT FROM NEW.content THEN
      PERFORM live_event(
        NEW.account_id, 'message.reaction', NEW.device_id, NEW.chat_id,
        COALESCE(NEW.reply_to_message_id, (
          SELECT t.id FROM message t
          WHERE t.chat_id = NEW.chat_id
            AND t.wa_message_id = NEW.target_wa_message_id)));
    END IF;
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_notify('live_events', json_strip_nulls(json_build_object(
      'a', NEW.account_id, 't', 'message.created', 'd', NEW.device_id,
      'c', NEW.chat_id, 'm', NEW.id,
      'r', CASE NEW.type WHEN 'INBOUND' THEN 'in' ELSE 'out' END
    ))::text);
    RETURN NULL;
  END IF;
  IF OLD.media_status IS DISTINCT FROM NEW.media_status THEN
    PERFORM live_event(
      NEW.account_id, 'media.updated', NEW.device_id, NEW.chat_id, NEW.id);
  END IF;
  IF OLD.status IS DISTINCT FROM NEW.status
    OR OLD.content IS DISTINCT FROM NEW.content
    OR OLD.content_type IS DISTINCT FROM NEW.content_type
    OR OLD.edited_at IS DISTINCT FROM NEW.edited_at
    OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at THEN
    PERFORM live_event(
      NEW.account_id, 'message.updated', NEW.device_id, NEW.chat_id, NEW.id);
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER "message_live_updated" ON "message";
CREATE TRIGGER "message_live_updated"
AFTER UPDATE OF "status", "content", "content_type", "edited_at", "deleted_at", "media_status" ON "message"
FOR EACH ROW
WHEN (OLD."status" IS DISTINCT FROM NEW."status"
  OR OLD."content" IS DISTINCT FROM NEW."content"
  OR OLD."content_type" IS DISTINCT FROM NEW."content_type"
  OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at"
  OR OLD."deleted_at" IS DISTINCT FROM NEW."deleted_at"
  OR OLD."media_status" IS DISTINCT FROM NEW."media_status")
EXECUTE FUNCTION message_live();

COMMIT;
