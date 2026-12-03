-- CreateEnum
CREATE TYPE "media_status" AS ENUM ('PENDING', 'STORED', 'FAILED', 'UNAVAILABLE', 'NOT_STORED');

-- AlterTable
ALTER TABLE "chat" ADD COLUMN     "avatar_checked_at" TIMESTAMP(3),
ADD COLUMN     "avatar_key" TEXT;

-- CreateTable
CREATE TABLE "message_media" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "status" "media_status" NOT NULL DEFAULT 'PENDING',
    "storage_key" TEXT,
    "mime_type" TEXT,
    "size_bytes" INTEGER,
    "claimed_at" TIMESTAMP(3),
    "stored_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stored_file_deletion" (
    "id" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),
    "failed_at" TIMESTAMP(3),

    CONSTRAINT "stored_file_deletion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "message_media_message_id_key" ON "message_media"("message_id");

-- CreateIndex
CREATE INDEX "message_media_status_claimed_at_idx" ON "message_media"("status", "claimed_at");

-- CreateIndex
CREATE INDEX "message_media_account_id_idx" ON "message_media"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "stored_file_deletion_storage_key_key" ON "stored_file_deletion"("storage_key");

-- CreateIndex
CREATE INDEX "stored_file_deletion_deleted_at_requested_at_idx" ON "stored_file_deletion"("deleted_at", "requested_at");

-- AddForeignKey
ALTER TABLE "message_media" ADD CONSTRAINT "message_media_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "message"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Hand-written: what Prisma cannot model ─────────────────────────────────

-- One row per message with media, whoever writes the message (the connector,
-- the official and the Instagram inboxes). A story mention is never kept (P14).
CREATE FUNCTION message_media_create() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO message_media
    (id, account_id, device_id, message_id, status, mime_type, size_bytes)
  VALUES (
    gen_random_uuid()::text, NEW.account_id, NEW.device_id, NEW.id,
    CASE
      WHEN NEW.content_type = 'mention'
        AND position('"story_mention"' IN NEW.content) > 0
      THEN 'NOT_STORED'::media_status
      ELSE 'PENDING'::media_status
    END,
    NEW.media_mime_type, NEW.media_size)
  ON CONFLICT (message_id) DO NOTHING;
  RETURN NULL;
END $$;

CREATE TRIGGER message_media_create
  AFTER INSERT ON message
  FOR EACH ROW WHEN (NEW.has_media)
  EXECUTE FUNCTION message_media_create();

CREATE TRIGGER message_media_create_late
  AFTER UPDATE OF has_media ON message
  FOR EACH ROW WHEN (NEW.has_media AND NOT OLD.has_media)
  EXECUTE FUNCTION message_media_create();

-- The messages that already have media.
INSERT INTO message_media
  (id, account_id, device_id, message_id, status, mime_type, size_bytes)
SELECT
  gen_random_uuid()::text, m.account_id, m.device_id, m.id,
  CASE
    WHEN m.content_type = 'mention'
      AND position('"story_mention"' IN m.content) > 0
    THEN 'NOT_STORED'::media_status
    ELSE 'PENDING'::media_status
  END,
  m.media_mime_type, m.media_size
FROM message m
WHERE m.has_media
ON CONFLICT (message_id) DO NOTHING;

-- A file whose row goes away (or is replaced) is deleted later, with a record
-- (`stored_file_deletion`). TG_ARGV[0] is the column with the key.
CREATE FUNCTION stored_file_forget() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO stored_file_deletion (id, storage_key, account_id, source)
  VALUES (
    gen_random_uuid()::text, to_jsonb(OLD) ->> TG_ARGV[0], OLD.account_id,
    TG_TABLE_NAME)
  ON CONFLICT (storage_key) DO NOTHING;
  RETURN NULL;
END $$;

CREATE TRIGGER message_media_forget
  AFTER DELETE ON message_media
  FOR EACH ROW WHEN (OLD.storage_key IS NOT NULL)
  EXECUTE FUNCTION stored_file_forget('storage_key');

CREATE TRIGGER message_media_forget_replaced
  AFTER UPDATE OF storage_key ON message_media
  FOR EACH ROW WHEN (
    OLD.storage_key IS NOT NULL
    AND OLD.storage_key IS DISTINCT FROM NEW.storage_key)
  EXECUTE FUNCTION stored_file_forget('storage_key');

-- A deleted message keeps its place without its content, and so without its
-- file: clearing the key records it for deletion (`message_media_forget_replaced`).
CREATE FUNCTION message_media_revoke() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE message_media
  SET status = 'UNAVAILABLE', storage_key = NULL, updated_at = now()
  WHERE message_id = NEW.id AND status <> 'UNAVAILABLE';
  RETURN NULL;
END $$;

CREATE TRIGGER message_media_revoke
  AFTER UPDATE OF deleted_at ON message
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION message_media_revoke();

CREATE TRIGGER contact_avatar_forget
  AFTER DELETE ON contact
  FOR EACH ROW WHEN (OLD.avatar_key IS NOT NULL)
  EXECUTE FUNCTION stored_file_forget('avatar_key');

CREATE TRIGGER contact_avatar_forget_replaced
  AFTER UPDATE OF avatar_key ON contact
  FOR EACH ROW WHEN (
    OLD.avatar_key IS NOT NULL
    AND OLD.avatar_key IS DISTINCT FROM NEW.avatar_key)
  EXECUTE FUNCTION stored_file_forget('avatar_key');

CREATE TRIGGER chat_avatar_forget
  AFTER DELETE ON chat
  FOR EACH ROW WHEN (OLD.avatar_key IS NOT NULL)
  EXECUTE FUNCTION stored_file_forget('avatar_key');

CREATE TRIGGER chat_avatar_forget_replaced
  AFTER UPDATE OF avatar_key ON chat
  FOR EACH ROW WHEN (
    OLD.avatar_key IS NOT NULL
    AND OLD.avatar_key IS DISTINCT FROM NEW.avatar_key)
  EXECUTE FUNCTION stored_file_forget('avatar_key');
