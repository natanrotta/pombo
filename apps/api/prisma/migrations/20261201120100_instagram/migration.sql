-- Instagram: its devices, webhooks, send queue, comments and mentions. Every
-- change only adds something, so the previous version still runs on this schema,
-- as long as no Instagram device exists.
BEGIN;

-- CreateEnum
CREATE TYPE "instagram_api" AS ENUM ('FACEBOOK', 'INSTAGRAM');

-- CreateEnum
CREATE TYPE "instagram_interaction_kind" AS ENUM ('COMMENT', 'LIVE_COMMENT', 'MENTION');

-- CreateEnum
CREATE TYPE "instagram_reply_kind" AS ENUM ('PUBLIC', 'PRIVATE');

-- AlterTable
ALTER TABLE "chat" ADD COLUMN     "igsid" TEXT;

-- AlterTable
ALTER TABLE "message" ADD COLUMN     "deleted_at" TIMESTAMP(3),
ADD COLUMN     "edited_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "device_instagram" (
    "device_id" TEXT NOT NULL,
    "type" "device_type" NOT NULL DEFAULT 'INSTAGRAM',
    "account_id" TEXT NOT NULL,
    "instagram_id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "api" "instagram_api" NOT NULL,
    "token_encrypted" TEXT NOT NULL,
    "token_expires_at" TIMESTAMP(3),
    "token_changed_at" TIMESTAMP(3) NOT NULL,
    "status" "official_device_status" NOT NULL DEFAULT 'PENDING_WEBHOOK',
    "status_reason" TEXT,
    "status_changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "first_webhook_at" TIMESTAMP(3),
    "health_checked_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_instagram_pkey" PRIMARY KEY ("device_id")
);

-- CreateTable
CREATE TABLE "instagram_webhook_event" (
    "id" TEXT NOT NULL,
    "body_sha256" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "status" "official_webhook_event_status" NOT NULL DEFAULT 'PENDING',
    "announced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),

    CONSTRAINT "instagram_webhook_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instagram_outbox" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status" "message_status" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "send_after" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_until" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instagram_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instagram_interaction" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "kind" "instagram_interaction_kind" NOT NULL,
    "external_id" TEXT NOT NULL,
    "comment_id" TEXT,
    "media_id" TEXT,
    "parent_id" TEXT,
    "author_id" TEXT,
    "username" TEXT,
    "text" TEXT,
    "permalink" TEXT,
    "is_ours" BOOLEAN NOT NULL DEFAULT false,
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instagram_interaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instagram_interaction_reply" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "interaction_id" TEXT NOT NULL,
    "kind" "instagram_reply_kind" NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "source" "message_source" NOT NULL,
    "sent_by_user_id" TEXT,
    "status" "message_status" NOT NULL DEFAULT 'SENDING',
    "external_id" TEXT,
    "error_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instagram_interaction_reply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "device_instagram_instagram_id_key" ON "device_instagram"("instagram_id");

-- CreateIndex
CREATE INDEX "device_instagram_health_checked_at_idx" ON "device_instagram"("health_checked_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_instagram_device_id_type_account_id_key" ON "device_instagram"("device_id", "type", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "instagram_webhook_event_body_sha256_key" ON "instagram_webhook_event"("body_sha256");

-- CreateIndex
CREATE INDEX "instagram_webhook_event_status_announced_at_idx" ON "instagram_webhook_event"("status", "announced_at");

-- CreateIndex
CREATE INDEX "instagram_webhook_event_received_at_idx" ON "instagram_webhook_event"("received_at");

-- CreateIndex
CREATE INDEX "instagram_outbox_chat_id_idx" ON "instagram_outbox"("chat_id");

-- CreateIndex
CREATE INDEX "instagram_outbox_status_send_after_idx" ON "instagram_outbox"("status", "send_after");

-- CreateIndex
CREATE INDEX "instagram_outbox_created_at_idx" ON "instagram_outbox"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "instagram_outbox_device_id_idempotency_key_key" ON "instagram_outbox"("device_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "instagram_interaction_device_id_occurred_at_id_idx" ON "instagram_interaction"("device_id", "occurred_at", "id");

-- CreateIndex
CREATE INDEX "instagram_interaction_device_id_media_id_idx" ON "instagram_interaction"("device_id", "media_id");

-- CreateIndex
CREATE INDEX "instagram_interaction_created_at_idx" ON "instagram_interaction"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "instagram_interaction_device_id_kind_external_id_key" ON "instagram_interaction"("device_id", "kind", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX "instagram_interaction_id_device_id_key" ON "instagram_interaction"("id", "device_id");

-- CreateIndex
CREATE INDEX "instagram_interaction_reply_interaction_id_created_at_idx" ON "instagram_interaction_reply"("interaction_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "instagram_interaction_reply_device_id_idempotency_key_key" ON "instagram_interaction_reply"("device_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "chat_device_id_igsid_key" ON "chat"("device_id", "igsid");

-- AddForeignKey
ALTER TABLE "device_instagram" ADD CONSTRAINT "device_instagram_device_id_type_account_id_fkey" FOREIGN KEY ("device_id", "type", "account_id") REFERENCES "device"("id", "type", "account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instagram_outbox" ADD CONSTRAINT "instagram_outbox_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instagram_outbox" ADD CONSTRAINT "instagram_outbox_instagram_fkey" FOREIGN KEY ("device_id") REFERENCES "device_instagram"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instagram_outbox" ADD CONSTRAINT "instagram_outbox_chat_id_device_id_fkey" FOREIGN KEY ("chat_id", "device_id") REFERENCES "chat"("id", "device_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instagram_outbox" ADD CONSTRAINT "instagram_outbox_id_fkey" FOREIGN KEY ("id") REFERENCES "message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instagram_interaction" ADD CONSTRAINT "instagram_interaction_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instagram_interaction" ADD CONSTRAINT "instagram_interaction_instagram_fkey" FOREIGN KEY ("device_id") REFERENCES "device_instagram"("device_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instagram_interaction_reply" ADD CONSTRAINT "instagram_interaction_reply_interaction_id_device_id_fkey" FOREIGN KEY ("interaction_id", "device_id") REFERENCES "instagram_interaction"("id", "device_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================
-- What Prisma cannot express. No later diff recreates any of it.
-- ============================================================

-- With the foreign key on (device_id, type), a device can only have the details
-- of its own type.
ALTER TABLE "device_instagram" ADD CONSTRAINT "device_instagram_type_chk" CHECK ("type" = 'INSTAGRAM');

-- Each type of chat has its own identities. An unofficial one has no window.
ALTER TABLE "chat" DROP CONSTRAINT "chat_identity_chk";
ALTER TABLE "chat" ADD CONSTRAINT "chat_identity_chk" CHECK (
  CASE "type"
    WHEN 'WHATSAPP' THEN
      "jid" IS NOT NULL AND "bsuid" IS NULL AND "igsid" IS NULL AND "username" IS NULL AND "close_window_at" IS NULL
    WHEN 'WHATSAPP_OFFICIAL' THEN
      "jid" IS NULL AND "igsid" IS NULL AND NOT "is_group" AND ("bsuid" IS NOT NULL OR "phone" IS NOT NULL)
    WHEN 'INSTAGRAM' THEN
      "igsid" IS NOT NULL AND "jid" IS NULL AND "bsuid" IS NULL AND "phone" IS NULL AND NOT "is_group"
    -- A new type of device has no chats until its rule is written here.
    ELSE false
  END
);

-- The sweep and every send look for the oldest open one of a chat.
CREATE INDEX "instagram_outbox_open_idx" ON "instagram_outbox" ("chat_id", "created_at", "id") WHERE "status" IN ('PENDING', 'SENDING');

-- Meta allows a single private answer to a comment. One that may have left
-- counts.
CREATE UNIQUE INDEX "instagram_interaction_reply_private_key" ON "instagram_interaction_reply" ("interaction_id") WHERE "kind" = 'PRIVATE' AND "status" <> 'FAILED';

COMMIT;
