-- The content of the messages is not encrypted any more, and three structures
-- that only repeated or split others are gone.
--
-- STOP THE API, THE WORKER AND THE CONNECTOR FIRST, and convert the rows that
-- are still sealed before starting them again: "Remove the encryption of the
-- messages", in infra/RUNBOOK.md. This migration has no key, so it only moves
-- and renames: the sealed values stay as they are. An older version cannot run
-- on the new schema.
--
-- Prisma does not run a migration in one transaction by itself. Without this
-- one, an error in the middle would leave half of it applied.
BEGIN;

-- The request of an official send is also the `raw` of its message, which is
-- sealed for the same device.
UPDATE "message" m
SET "raw_encrypted" = o."request_encrypted"
FROM "whatsapp_official_outbox" o
WHERE o."id" = m."id" AND m."raw_encrypted" IS NULL;

ALTER TABLE "whatsapp_official_outbox" DROP COLUMN "request_encrypted";

-- A rename keeps the data. The trigger follows it, but not the function that it
-- calls, so no message may change before the function is replaced.
ALTER TABLE "message" RENAME COLUMN "content_encrypted" TO "content";
ALTER TABLE "message" RENAME COLUMN "raw_encrypted" TO "raw";
ALTER TABLE "outbox_message" RENAME COLUMN "content_encrypted" TO "content";
ALTER TABLE "webhook_delivery" RENAME COLUMN "payload_encrypted" TO "payload";
ALTER TABLE "whatsapp_official_webhook_event" RENAME COLUMN "payload_encrypted" TO "payload";

CREATE OR REPLACE FUNCTION "message_snapshot"(m "message") RETURNS jsonb
LANGUAGE sql STABLE
SET search_path FROM CURRENT
AS $$
  SELECT jsonb_build_object(
    'id', m."id",
    'type', m."type",
    'contentType', m."content_type",
    'senderName', m."sender_name",
    'status', m."status",
    'content', m."content",
    'occurredAt', to_char(m."occurred_at", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'errorCode', m."error_code",
    'errorReason', m."error_reason"
  );
$$;

DROP TRIGGER "message_sync_chat" ON "message";
CREATE TRIGGER "message_sync_chat"
AFTER INSERT OR DELETE OR UPDATE OF "status", "chat_id", "read_at", "content", "error_code", "error_reason" ON "message"
FOR EACH ROW EXECUTE FUNCTION "message_sync_chat"();

UPDATE "chat"
SET "last_message" = ("last_message" - 'contentEncrypted')
  || jsonb_build_object('content', "last_message"->'contentEncrypted')
WHERE "last_message" IS NOT NULL;

-- Every device has exactly one row of settings. One without it has no secret to
-- sign with, and the NOT NULL stops the migration instead of making one up.
ALTER TABLE "device"
  ADD COLUMN "signing_secret" TEXT,
  ADD COLUMN "waiting_max_chats" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "waiting_max_wait_minutes" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN "waiting_messages_per_chat" INTEGER NOT NULL DEFAULT 15;

UPDATE "device" d
SET "signing_secret" = s."signing_secret",
    "waiting_max_chats" = s."waiting_max_chats",
    "waiting_max_wait_minutes" = s."waiting_max_wait_minutes",
    "waiting_messages_per_chat" = s."waiting_messages_per_chat"
FROM "device_webhook_settings" s
WHERE s."device_id" = d."id";

ALTER TABLE "device" ALTER COLUMN "signing_secret" SET NOT NULL;

-- The same limits as `WAITING_LIMITS`, in @pingo/shared-types: outside of them,
-- the agent could be called every time.
ALTER TABLE "device" ADD CONSTRAINT "device_waiting_limits_chk" CHECK (
  "waiting_max_chats" BETWEEN 1 AND 100
  AND "waiting_max_wait_minutes" BETWEEN 1 AND 1440
  AND "waiting_messages_per_chat" BETWEEN 1 AND 50
);

DROP TABLE "device_webhook_settings";

-- One job now fetches a page and saves it. An import that did not end starts
-- again from its first page: saving a template twice changes nothing. One that
-- was running also gets its time back, or a long stop would make it fail.
ALTER TABLE "message_template_sync"
  ADD COLUMN "next_page" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "next_cursor" TEXT,
  DROP COLUMN "total_pages";

UPDATE "message_template_sync" SET "saved_templates" = 0 WHERE "status" <> 'DONE';
UPDATE "message_template_sync" SET "announced_at" = now() AT TIME ZONE 'UTC' WHERE "status" = 'RUNNING';

DROP TABLE "message_template_sync_page";

UPDATE "queue_dead_letter"
SET "status" = 'DISCARDED',
    "resolution_note" = 'The queue that saved the pages of templates does not exist any more. Import the templates again.',
    "resolved_at" = now() AT TIME ZONE 'UTC'
WHERE "queue" = 'official-template-save' AND "status" IN ('OPEN', 'REDRIVE_REQUESTED');

COMMIT;
