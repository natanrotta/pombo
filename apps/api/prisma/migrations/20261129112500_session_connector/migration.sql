-- The WhatsApp sessions move from Baileys (inside the API) to the Go connector.
--
-- DESTRUCTIVE, on purpose:
--   * `auth_key` (Baileys keys) cannot be converted to whatsmeow, so every number
--     has to be paired again. The old companion stays listed under "Linked
--     devices" on the phone until it is removed there.
--   * `outbox_message` rows are dropped: their plaintext content does not fit the
--     encrypted columns. The table was a queue with a 24 h TTL, never history.
-- Existing API tokens could only send, so they keep only that, files from URLs
-- included (with nothing to read, a URL has nothing to leak). Reading needs a
-- new token.
-- BEFORE DEPLOYING: take a backup (`make backup-now`).
-- ROLLBACK: restore that dump. The older API cannot run on this schema. The
-- `whatsmeow` schema (see below) is not in it: drop it by hand.
--
-- The connector keeps its keys in the separate schema `whatsmeow`, which it
-- creates and migrates itself.

-- The API being replaced may still be accepting messages: one inserted between
-- the DELETE and the NOT NULL columns would make this migration fail.
LOCK TABLE "outbox_message" IN ACCESS EXCLUSIVE MODE;
DELETE FROM "outbox_message";
ALTER TABLE "outbox_message" DROP CONSTRAINT IF EXISTS "outbox_message_text_xor_payload_chk";

-- Nothing is linked any more: show it, instead of a status nobody will update.
UPDATE "device"
SET "status" = 'LOGGED_OUT'
WHERE "identifier" IS NOT NULL OR "status" <> 'DISCONNECTED';

-- CreateEnum
CREATE TYPE "outbox_source" AS ENUM ('dashboard', 'api', 'mcp');

-- CreateEnum
CREATE TYPE "webhook_delivery_status" AS ENUM ('PENDING', 'DELIVERED', 'DEAD');

-- AlterEnum
ALTER TYPE "device_status" ADD VALUE 'REPLACED';
ALTER TYPE "device_status" ADD VALUE 'TEMP_BANNED';
ALTER TYPE "device_status" ADD VALUE 'BANNED';
ALTER TYPE "device_status" ADD VALUE 'CLIENT_OUTDATED';
ALTER TYPE "device_status" ADD VALUE 'NEEDS_OPERATOR';

-- AlterEnum
ALTER TYPE "message_status" ADD VALUE 'HELD';
ALTER TYPE "message_status" ADD VALUE 'SENDING';
ALTER TYPE "message_status" ADD VALUE 'UNCERTAIN';

-- AlterEnum
ALTER TYPE "outbox_message_type" ADD VALUE 'reaction';

-- DropForeignKey
ALTER TABLE "auth_key" DROP CONSTRAINT "auth_key_device_id_fkey";

-- DropIndex
DROP INDEX "outbox_message_device_id_idx";

-- AlterTable
ALTER TABLE "api_token" ADD COLUMN     "allowed_recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "device_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "name" TEXT NOT NULL DEFAULT 'API',
ADD COLUMN     "allow_media_urls" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "scopes" TEXT[] DEFAULT ARRAY['send']::TEXT[];
-- Only for the rows that already existed: a new token must choose its scopes,
-- and starts without files from URLs.
ALTER TABLE "api_token" ALTER COLUMN "scopes" DROP DEFAULT,
ALTER COLUMN "allow_media_urls" SET DEFAULT false;

-- AlterTable
ALTER TABLE "device" ADD COLUMN     "auto_connect" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "outreach_paused_until" TIMESTAMP(3),
ADD COLUMN     "phone_last_seen_at" TIMESTAMP(3),
ADD COLUMN     "require_approval" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "resume_at" TIMESTAMP(3),
ADD COLUMN     "status_changed_at" TIMESTAMP(3),
ADD COLUMN     "status_code" INTEGER,
ADD COLUMN     "status_reason" TEXT,
ADD COLUMN     "wa_jid" TEXT,
ADD COLUMN     "webhook_on_alert_url" TEXT;

-- AlterTable
ALTER TABLE "outbox_message" DROP COLUMN "payload",
DROP COLUMN "text",
ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "content_encrypted" TEXT NOT NULL,
ADD COLUMN     "is_first_contact" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "request_hash" TEXT NOT NULL,
ADD COLUMN     "send_after" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "source" "outbox_source" NOT NULL DEFAULT 'dashboard',
ALTER COLUMN "type" DROP DEFAULT;

-- DropTable
DROP TABLE "auth_key";

-- CreateTable
CREATE TABLE "device_connection_log" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "status" "device_status" NOT NULL,
    "reason" TEXT,
    "code" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_connection_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_event_stream" (
    "device_id" TEXT NOT NULL,
    "last_seq" INTEGER NOT NULL DEFAULT 0,
    "relayed_seq" INTEGER NOT NULL DEFAULT 0,
    "relayed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_event_stream_pkey" PRIMARY KEY ("device_id")
);

-- CreateTable
CREATE TABLE "device_event" (
    "device_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_event_pkey" PRIMARY KEY ("device_id","seq")
);

-- CreateTable
CREATE TABLE "chat" (
    "device_id" TEXT NOT NULL,
    "jid" TEXT NOT NULL,
    "phone" TEXT,
    "name" TEXT,
    "is_group" BOOLEAN NOT NULL DEFAULT false,
    "last_message_at" TIMESTAMP(3),
    "last_inbound_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chat_pkey" PRIMARY KEY ("device_id","jid")
);

-- CreateTable
CREATE TABLE "message" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "chat_jid" TEXT NOT NULL,
    "wa_message_id" TEXT NOT NULL,
    "sender_jid" TEXT NOT NULL,
    "sender_name" TEXT,
    "from_me" BOOLEAN NOT NULL,
    "type" TEXT NOT NULL,
    "has_media" BOOLEAN NOT NULL DEFAULT false,
    "content_encrypted" TEXT NOT NULL,
    "raw_encrypted" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_delivery" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "event_seq" INTEGER NOT NULL,
    "event_type" TEXT NOT NULL,
    "hook" TEXT NOT NULL,
    "payload_encrypted" TEXT NOT NULL,
    "status" "webhook_delivery_status" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_status_code" INTEGER,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webhook_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "device_connection_log_device_id_created_at_idx" ON "device_connection_log"("device_id", "created_at");

-- CreateIndex
CREATE INDEX "device_connection_log_created_at_idx" ON "device_connection_log"("created_at");

-- CreateIndex
CREATE INDEX "device_event_created_at_idx" ON "device_event"("created_at");

-- CreateIndex
CREATE INDEX "chat_device_id_phone_idx" ON "chat"("device_id", "phone");

-- CreateIndex
CREATE INDEX "chat_device_id_last_message_at_idx" ON "chat"("device_id", "last_message_at");

-- CreateIndex
CREATE INDEX "message_device_id_chat_jid_sent_at_idx" ON "message"("device_id", "chat_jid", "sent_at");

-- CreateIndex
CREATE INDEX "message_device_id_wa_message_id_idx" ON "message"("device_id", "wa_message_id");

-- CreateIndex
CREATE INDEX "message_created_at_idx" ON "message"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "message_device_id_chat_jid_wa_message_id_key" ON "message"("device_id", "chat_jid", "wa_message_id");

-- CreateIndex
CREATE INDEX "webhook_delivery_status_next_attempt_at_idx" ON "webhook_delivery"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "webhook_delivery_device_id_status_created_at_idx" ON "webhook_delivery"("device_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "webhook_delivery_created_at_idx" ON "webhook_delivery"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_delivery_device_id_event_seq_hook_key" ON "webhook_delivery"("device_id", "event_seq", "hook");

-- CreateIndex
CREATE INDEX "outbox_message_device_id_status_send_after_idx" ON "outbox_message"("device_id", "status", "send_after");

-- CreateIndex
CREATE INDEX "outbox_message_device_id_to_jid_created_at_idx" ON "outbox_message"("device_id", "to_jid", "created_at");

-- CreateIndex
CREATE INDEX "outbox_message_created_at_idx" ON "outbox_message"("created_at");

-- AddForeignKey
ALTER TABLE "device_connection_log" ADD CONSTRAINT "device_connection_log_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_event_stream" ADD CONSTRAINT "device_event_stream_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_event" ADD CONSTRAINT "device_event_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat" ADD CONSTRAINT "chat_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message" ADD CONSTRAINT "message_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Two devices must never share one WhatsApp session.
CREATE UNIQUE INDEX "device_wa_jid_key" ON "device"("wa_jid");

-- Not modeled in schema.prisma: a token always has at least one scope, and only
-- known ones. A typo must not create a token that silently can do nothing (or,
-- one day, more than intended).
ALTER TABLE "api_token" ADD CONSTRAINT "api_token_scopes_chk" CHECK (
  "scopes" IS NOT NULL AND cardinality("scopes") > 0 AND "scopes" <@ ARRAY['read', 'send']::TEXT[]
);
