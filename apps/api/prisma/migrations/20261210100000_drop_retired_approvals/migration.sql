-- What the approvals left behind: the `HELD` value of `message_status` and the
-- column `device_whatsapp.require_approval`. Nothing has written or read either
-- since `20261202120000_remove_approvals`, which settled every HELD row.
--
-- Postgres cannot drop an enum value in place: the type is built again without
-- it. A column whose type changes cannot be named by a trigger, and an index or
-- a CHECK that compares it with a value of the old type cannot be rebuilt, so
-- those are dropped first and created again, the same as before.
--
-- Prisma does not run a migration in one transaction by itself.
BEGIN;

DROP TRIGGER "message_sync_chat" ON "message";
DROP TRIGGER "message_live_updated" ON "message";

DROP INDEX "outbox_message_open_idx";
DROP INDEX "whatsapp_official_outbox_open_idx";
DROP INDEX "instagram_outbox_open_idx";
DROP INDEX "instagram_interaction_reply_private_key";

ALTER TABLE "message" DROP CONSTRAINT "message_outbound_chk";
ALTER TABLE "message" DROP CONSTRAINT "message_error_chk";

ALTER TYPE "message_status" RENAME TO "message_status_old";
CREATE TYPE "message_status" AS ENUM ('PENDING', 'SENDING', 'UNCERTAIN', 'SERVER_ACK', 'DELIVERY_ACK', 'READ', 'PLAYED', 'FAILED');

ALTER TABLE "message"
  ALTER COLUMN "status" TYPE "message_status" USING "status"::text::"message_status";
ALTER TABLE "outbox_message"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "message_status" USING "status"::text::"message_status",
  ALTER COLUMN "status" SET DEFAULT 'PENDING';
ALTER TABLE "whatsapp_official_outbox"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "message_status" USING "status"::text::"message_status",
  ALTER COLUMN "status" SET DEFAULT 'PENDING';
ALTER TABLE "instagram_outbox"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "message_status" USING "status"::text::"message_status",
  ALTER COLUMN "status" SET DEFAULT 'PENDING';
ALTER TABLE "instagram_interaction_reply"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "message_status" USING "status"::text::"message_status",
  ALTER COLUMN "status" SET DEFAULT 'SENDING';

DROP TYPE "message_status_old";

-- Only what we sent has a status, a source and a sender, and only what we send
-- can still be without the provider's id.
ALTER TABLE "message" ADD CONSTRAINT "message_outbound_chk" CHECK (
  "type" = 'OUTBOUND'
  OR ("status" IS NULL AND "source" IS NULL AND "sent_by_user_id" IS NULL AND "wa_message_id" IS NOT NULL)
);

-- An error belongs to a message that failed, or to one that arrived broken.
ALTER TABLE "message" ADD CONSTRAINT "message_error_chk" CHECK (
  ("error_code" IS NULL AND "error_reason" IS NULL AND "error_details" IS NULL)
  OR "type" = 'INBOUND'
  OR "status" = 'FAILED'
);

CREATE INDEX "outbox_message_open_idx" ON "outbox_message" ("device_id", "to_jid", "created_at", "id") WHERE "status" IN ('PENDING', 'SENDING');
CREATE INDEX "whatsapp_official_outbox_open_idx" ON "whatsapp_official_outbox" ("chat_id", "created_at", "id") WHERE "status" IN ('PENDING', 'SENDING');
CREATE INDEX "instagram_outbox_open_idx" ON "instagram_outbox" ("chat_id", "created_at", "id") WHERE "status" IN ('PENDING', 'SENDING');
CREATE UNIQUE INDEX "instagram_interaction_reply_private_key" ON "instagram_interaction_reply" ("interaction_id") WHERE "kind" = 'PRIVATE' AND "status" <> 'FAILED';

CREATE TRIGGER "message_sync_chat"
  AFTER INSERT OR DELETE OR UPDATE OF "status", "chat_id", "read_at", "content", "error_code", "error_reason", "deleted_scope" ON "message"
  FOR EACH ROW EXECUTE FUNCTION message_sync_chat();

CREATE TRIGGER "message_live_updated"
  AFTER UPDATE OF "status", "content", "content_type", "edited_at", "deleted_at" ON "message"
  FOR EACH ROW
  WHEN (
    OLD."status" IS DISTINCT FROM NEW."status"
    OR OLD."content" IS DISTINCT FROM NEW."content"
    OR OLD."content_type" IS DISTINCT FROM NEW."content_type"
    OR OLD."edited_at" IS DISTINCT FROM NEW."edited_at"
    OR OLD."deleted_at" IS DISTINCT FROM NEW."deleted_at"
  )
  EXECUTE FUNCTION message_live();

ALTER TABLE "device_whatsapp" DROP COLUMN "require_approval";

COMMIT;
