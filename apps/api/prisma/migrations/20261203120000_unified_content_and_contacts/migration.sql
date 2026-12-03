-- CreateEnum
CREATE TYPE "message_deleted_scope" AS ENUM ('EVERYONE', 'ME');

-- AlterTable
ALTER TABLE "chat" ADD COLUMN     "contact_id" TEXT;

-- AlterTable
ALTER TABLE "message" ADD COLUMN     "deleted_scope" "message_deleted_scope";

-- CreateTable
CREATE TABLE "contact" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "account_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "type" "device_type" NOT NULL,
    "phone" TEXT,
    "jid" TEXT,
    "bsuid" TEXT,
    "igsid" TEXT,
    "username" TEXT,
    "name" TEXT,
    "avatar_key" TEXT,
    "avatar_checked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contact_device_id_phone_idx" ON "contact"("device_id", "phone");

-- CreateIndex
CREATE INDEX "contact_device_id_jid_idx" ON "contact"("device_id", "jid");

-- CreateIndex
CREATE INDEX "contact_device_id_igsid_idx" ON "contact"("device_id", "igsid");

-- CreateIndex
CREATE INDEX "chat_contact_id_idx" ON "chat"("contact_id");

-- AddForeignKey
ALTER TABLE "chat" ADD CONSTRAINT "chat_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact" ADD CONSTRAINT "contact_device_id_type_account_id_fkey" FOREIGN KEY ("device_id", "type", "account_id") REFERENCES "device"("id", "type", "account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Deleted messages say for whom ───────────────────────────────────────────
-- Until now only Instagram deleted, and only the author did.
UPDATE "message" SET "deleted_scope" = 'EVERYONE' WHERE "deleted_at" IS NOT NULL;

ALTER TABLE "message" ADD CONSTRAINT "message_deleted_scope_chk"
  CHECK (("deleted_at" IS NULL) = ("deleted_scope" IS NULL));

-- The preview of a chat shows that its newest message was deleted.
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
    'errorReason', m."error_reason",
    'deletedScope', m."deleted_scope"
  );
$$;

DROP TRIGGER "message_sync_chat" ON "message";
CREATE TRIGGER "message_sync_chat"
AFTER INSERT OR DELETE OR UPDATE OF "status", "chat_id", "read_at", "content", "error_code", "error_reason", "deleted_scope" ON "message"
FOR EACH ROW EXECUTE FUNCTION "message_sync_chat"();

-- ── Every private chat has its contact ──────────────────────────────────────
-- The chats that exist get theirs first, before the triggers exist.
CREATE TEMP TABLE "chat_contact" AS
SELECT "id" AS "chat_id", (gen_random_uuid())::text AS "contact_id"
FROM "chat"
WHERE NOT "is_group";

INSERT INTO "contact" ("id", "account_id", "device_id", "type", "phone", "jid", "bsuid", "igsid", "username", "name")
SELECT cc."contact_id", c."account_id", c."device_id", c."type", c."phone", c."jid", c."bsuid", c."igsid", c."username", c."name"
FROM "chat_contact" cc
JOIN "chat" c ON c."id" = cc."chat_id";

UPDATE "chat" c
SET "contact_id" = cc."contact_id"
FROM "chat_contact" cc
WHERE c."id" = cc."chat_id";

DROP TABLE "chat_contact";

-- AFTER, not BEFORE: the connector and Instagram save a chat with
-- INSERT … ON CONFLICT DO UPDATE on every message, and a BEFORE INSERT trigger
-- runs even when the row already exists. AFTER INSERT runs only for a row that
-- was really created.
CREATE FUNCTION "chat_link_contact"() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
  "new_contact_id" text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO "contact" ("account_id", "device_id", "type", "phone", "jid", "bsuid", "igsid", "username", "name")
    VALUES (NEW."account_id", NEW."device_id", NEW."type", NEW."phone", NEW."jid", NEW."bsuid", NEW."igsid", NEW."username", NEW."name")
    RETURNING "id" INTO "new_contact_id";
    -- Touches no column of the identity: the UPDATE trigger does not run.
    UPDATE "chat" SET "contact_id" = "new_contact_id" WHERE "id" = NEW."id";
    RETURN NULL;
  END IF;

  -- What the chat learned about the person. A chat that forgets something (a
  -- merge) does not make the contact forget it.
  UPDATE "contact"
  SET "phone" = COALESCE(NEW."phone", "phone"),
      "jid" = COALESCE(NEW."jid", "jid"),
      "bsuid" = COALESCE(NEW."bsuid", "bsuid"),
      "igsid" = COALESCE(NEW."igsid", "igsid"),
      "username" = COALESCE(NEW."username", "username"),
      "name" = COALESCE(NEW."name", "name"),
      "updated_at" = CURRENT_TIMESTAMP
  WHERE "id" = NEW."contact_id";
  RETURN NULL;
END;
$$;

CREATE TRIGGER "chat_link_contact_insert"
AFTER INSERT ON "chat"
FOR EACH ROW
WHEN (NOT NEW."is_group" AND NEW."contact_id" IS NULL)
EXECUTE FUNCTION "chat_link_contact"();

CREATE TRIGGER "chat_link_contact_update"
AFTER UPDATE OF "phone", "jid", "bsuid", "igsid", "username", "name" ON "chat"
FOR EACH ROW
WHEN (NEW."contact_id" IS NOT NULL
  AND (OLD."phone", OLD."jid", OLD."bsuid", OLD."igsid", OLD."username", OLD."name")
    IS DISTINCT FROM (NEW."phone", NEW."jid", NEW."bsuid", NEW."igsid", NEW."username", NEW."name"))
EXECUTE FUNCTION "chat_link_contact"();

-- A chat that goes away (merged into another one) takes its contact along,
-- when no other chat points to it.
CREATE FUNCTION "contact_cleanup"() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
BEGIN
  DELETE FROM "contact" c
  WHERE c."id" = OLD."contact_id"
    AND NOT EXISTS (SELECT 1 FROM "chat" WHERE "contact_id" = OLD."contact_id");
  RETURN NULL;
END;
$$;

CREATE TRIGGER "contact_cleanup"
AFTER DELETE ON "chat"
FOR EACH ROW
WHEN (OLD."contact_id" IS NOT NULL)
EXECUTE FUNCTION "contact_cleanup"();
