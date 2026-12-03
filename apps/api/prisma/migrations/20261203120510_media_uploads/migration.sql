-- One upload (`POST /media`) for the three channels. A message sent with it
-- copies its file from the upload instead of downloading it from the channel.

-- AlterTable
ALTER TABLE "message_media" ADD COLUMN     "upload_id" TEXT;

-- AlterTable
ALTER TABLE "outbox_message" ADD COLUMN     "media_upload_id" TEXT;

-- CreateTable
CREATE TABLE "media_upload" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "file_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_upload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "media_upload_storage_key_key" ON "media_upload"("storage_key");

-- CreateIndex
CREATE INDEX "media_upload_account_id_created_at_idx" ON "media_upload"("account_id", "created_at");

-- CreateIndex
CREATE INDEX "media_upload_created_at_idx" ON "media_upload"("created_at");

-- AddForeignKey
ALTER TABLE "media_upload" ADD CONSTRAINT "media_upload_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Hand-written: what Prisma cannot model ─────────────────────────────────

-- As before (story mentions are never kept, P14), and a message of the QR code
-- that the connector writes for a send takes the upload of that send. The
-- connector gives the send its WhatsApp id before anything leaves, so the
-- outbox row is found whichever comes first, the answer or the echo.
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
    NEW.media_mime_type, NEW.media_size,
    CASE
      WHEN NEW.type = 'OUTBOUND' AND NEW.wa_message_id IS NOT NULL THEN (
        SELECT o.media_upload_id FROM outbox_message o
        WHERE o.wa_message_id = NEW.wa_message_id
          AND o.device_id = NEW.device_id)
    END)
  ON CONFLICT (message_id) DO NOTHING;
  RETURN NULL;
END $$;

-- The file of an upload that goes away is deleted later, with a record, as any
-- other (`stored_file_deletion`).
CREATE TRIGGER media_upload_forget
  AFTER DELETE ON media_upload
  FOR EACH ROW
  EXECUTE FUNCTION stored_file_forget('storage_key');
