-- What only the code guaranteed: a chat, its messages and its queue belong to
-- one device and one account, a device and its WABA too, and a row of a queue
-- never outlives its message or belongs to a device of the other type.

-- DropForeignKey
ALTER TABLE "chat" DROP CONSTRAINT "chat_device_id_type_fkey";

-- DropForeignKey
ALTER TABLE "device_whatsapp_official" DROP CONSTRAINT "device_whatsapp_official_device_id_type_fkey";

-- DropForeignKey
ALTER TABLE "device_whatsapp_official" DROP CONSTRAINT "device_whatsapp_official_official_account_id_fkey";

-- DropForeignKey
ALTER TABLE "message" DROP CONSTRAINT "message_chat_id_fkey";

-- DropForeignKey
ALTER TABLE "whatsapp_official_outbox" DROP CONSTRAINT "whatsapp_official_outbox_chat_id_fkey";

-- DropIndex
DROP INDEX "chat_account_id_last_message_at_idx";

-- DropIndex
DROP INDEX "device_whatsapp_official_device_id_type_key";

-- DropIndex
DROP INDEX "message_account_id_idx";

-- AlterTable
ALTER TABLE "device_whatsapp_official" ADD COLUMN     "account_id" TEXT;
UPDATE "device_whatsapp_official" o SET "account_id" = d."account_id" FROM "device" d WHERE d."id" = o."device_id";
ALTER TABLE "device_whatsapp_official" ALTER COLUMN "account_id" SET NOT NULL;

-- They are over, and their messages were already purged.
DELETE FROM "whatsapp_official_outbox" o WHERE NOT EXISTS (SELECT 1 FROM "message" m WHERE m."id" = o."id");

-- AlterTable
ALTER TABLE "message_template" ADD COLUMN     "changed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "message_template_sync" ADD COLUMN     "run_again" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "whatsapp_official_media" (
    "device_id" TEXT NOT NULL,
    "media_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_official_media_pkey" PRIMARY KEY ("device_id","media_id")
);

-- CreateIndex
CREATE INDEX "whatsapp_official_media_created_at_idx" ON "whatsapp_official_media"("created_at");

-- CreateIndex
CREATE INDEX "chat_device_id_last_inbound_at_idx" ON "chat"("device_id", "last_inbound_at");

-- CreateIndex
CREATE UNIQUE INDEX "chat_id_device_id_key" ON "chat"("id", "device_id");

-- CreateIndex
CREATE UNIQUE INDEX "chat_id_device_id_account_id_key" ON "chat"("id", "device_id", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_id_type_account_id_key" ON "device"("id", "type", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_whatsapp_official_device_id_type_account_id_key" ON "device_whatsapp_official"("device_id", "type", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_official_account_id_account_id_key" ON "whatsapp_official_account"("id", "account_id");

-- AddForeignKey
ALTER TABLE "chat" ADD CONSTRAINT "chat_device_id_type_account_id_fkey" FOREIGN KEY ("device_id", "type", "account_id") REFERENCES "device"("id", "type", "account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message" ADD CONSTRAINT "message_chat_id_device_id_account_id_fkey" FOREIGN KEY ("chat_id", "device_id", "account_id") REFERENCES "chat"("id", "device_id", "account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbox_message" ADD CONSTRAINT "outbox_message_whatsapp_fkey" FOREIGN KEY ("device_id") REFERENCES "device_whatsapp"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_whatsapp_official" ADD CONSTRAINT "device_whatsapp_official_device_id_type_account_id_fkey" FOREIGN KEY ("device_id", "type", "account_id") REFERENCES "device"("id", "type", "account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_whatsapp_official" ADD CONSTRAINT "device_whatsapp_official_official_account_id_account_id_fkey" FOREIGN KEY ("official_account_id", "account_id") REFERENCES "whatsapp_official_account"("id", "account_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_official_outbox" ADD CONSTRAINT "whatsapp_official_outbox_official_fkey" FOREIGN KEY ("device_id") REFERENCES "device_whatsapp_official"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_official_outbox" ADD CONSTRAINT "whatsapp_official_outbox_chat_id_device_id_fkey" FOREIGN KEY ("chat_id", "device_id") REFERENCES "chat"("id", "device_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_official_outbox" ADD CONSTRAINT "whatsapp_official_outbox_id_fkey" FOREIGN KEY ("id") REFERENCES "message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_official_media" ADD CONSTRAINT "whatsapp_official_media_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- What Prisma cannot express. The connector looks, for each message, for an
-- older one that still waits for the same person. Almost all of the rows are
-- over, and this index does not have them.
CREATE INDEX "outbox_message_open_idx" ON "outbox_message" ("device_id", "to_jid", "created_at", "id") WHERE "status" IN ('PENDING', 'SENDING');
