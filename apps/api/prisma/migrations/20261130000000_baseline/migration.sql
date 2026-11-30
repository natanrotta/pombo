-- The whole schema, for an EMPTY database.
--
-- It replaces the migrations from before the official WhatsApp. A database that
-- has them cannot be upgraded: this fails on the first type, and changes
-- nothing. Such a database has to be emptied first, the `whatsmeow` schema
-- included, and then every number is paired again ("Reset the database", in
-- infra/RUNBOOK.md).

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'PENDING');

-- CreateEnum
CREATE TYPE "device_type" AS ENUM ('WHATSAPP', 'WHATSAPP_OFFICIAL');

-- CreateEnum
CREATE TYPE "device_status" AS ENUM ('DISCONNECTED', 'CONNECTING', 'QR_PENDING', 'CONNECTED', 'LOGGED_OUT', 'REPLACED', 'TEMP_BANNED', 'BANNED', 'CLIENT_OUTDATED', 'NEEDS_OPERATOR');

-- CreateEnum
CREATE TYPE "message_status" AS ENUM ('HELD', 'PENDING', 'SENDING', 'UNCERTAIN', 'SERVER_ACK', 'DELIVERY_ACK', 'READ', 'PLAYED', 'FAILED');

-- CreateEnum
CREATE TYPE "message_direction" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "message_content_type" AS ENUM ('text', 'image', 'audio', 'video', 'document', 'sticker', 'reaction', 'location', 'contact', 'template', 'interactive', 'system', 'unsupported');

-- CreateEnum
CREATE TYPE "message_source" AS ENUM ('dashboard', 'api', 'mcp', 'phone');

-- CreateEnum
CREATE TYPE "official_device_status" AS ENUM ('PENDING_WEBHOOK', 'ACTIVE', 'CREDENTIALS_INVALID', 'BLOCKED');

-- CreateEnum
CREATE TYPE "official_webhook_event_status" AS ENUM ('PENDING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "template_sync_status" AS ENUM ('RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "dead_letter_status" AS ENUM ('OPEN', 'REDRIVE_REQUESTED', 'REDRIVEN', 'RESOLVED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "outbox_message_type" AS ENUM ('text', 'image', 'audio', 'video', 'document', 'reaction');

-- CreateEnum
CREATE TYPE "outbox_source" AS ENUM ('dashboard', 'api', 'mcp');

-- CreateEnum
CREATE TYPE "webhook_delivery_status" AS ENUM ('PENDING', 'DELIVERED', 'DEAD');

-- CreateTable
CREATE TABLE "account" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_token" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'API',
    "scopes" TEXT[],
    "device_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allowed_recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allow_media_urls" BOOLEAN NOT NULL DEFAULT false,
    "token_hash" TEXT NOT NULL,
    "token_prefix" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT,
    "google_id" TEXT,
    "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "avatar_url" TEXT,
    "language" TEXT NOT NULL DEFAULT 'pt-BR',
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "token_expires_at" TIMESTAMP(3),
    "refresh_token_hash" TEXT,
    "refresh_token_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_token" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_verification_pin" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "pin_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verification_pin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "type" "device_type" NOT NULL DEFAULT 'WHATSAPP',
    "name" TEXT NOT NULL,
    "identifier" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_whatsapp" (
    "device_id" TEXT NOT NULL,
    "type" "device_type" NOT NULL DEFAULT 'WHATSAPP',
    "status" "device_status" NOT NULL DEFAULT 'DISCONNECTED',
    "status_reason" TEXT,
    "status_code" INTEGER,
    "status_changed_at" TIMESTAMP(3),
    "resume_at" TIMESTAMP(3),
    "wa_jid" TEXT,
    "auto_connect" BOOLEAN NOT NULL DEFAULT false,
    "last_connected_at" TIMESTAMP(3),
    "phone_last_seen_at" TIMESTAMP(3),
    "outreach_paused_until" TIMESTAMP(3),
    "require_approval" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_whatsapp_pkey" PRIMARY KEY ("device_id")
);

-- CreateTable
CREATE TABLE "device_webhook_settings" (
    "device_id" TEXT NOT NULL,
    "signing_secret" TEXT NOT NULL,
    "waiting_max_chats" INTEGER NOT NULL DEFAULT 10,
    "waiting_max_wait_minutes" INTEGER NOT NULL DEFAULT 15,
    "waiting_messages_per_chat" INTEGER NOT NULL DEFAULT 15,

    CONSTRAINT "device_webhook_settings_pkey" PRIMARY KEY ("device_id")
);

-- CreateTable
CREATE TABLE "device_webhook" (
    "device_id" TEXT NOT NULL,
    "hook" TEXT NOT NULL,
    "url" TEXT,
    "secret_encrypted" TEXT,
    "enabled_at" TIMESTAMP(3),

    CONSTRAINT "device_webhook_pkey" PRIMARY KEY ("device_id","hook")
);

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
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "account_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "type" "device_type" NOT NULL DEFAULT 'WHATSAPP',
    "phone" TEXT,
    "jid" TEXT,
    "bsuid" TEXT,
    "username" TEXT,
    "name" TEXT,
    "is_group" BOOLEAN NOT NULL DEFAULT false,
    "unread_count" INTEGER NOT NULL DEFAULT 0,
    "last_message" JSONB,
    "last_message_at" TIMESTAMP(3),
    "last_inbound_at" TIMESTAMP(3),
    "close_window_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "account_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "type" "message_direction" NOT NULL,
    "content_type" "message_content_type" NOT NULL,
    "content_encrypted" TEXT NOT NULL,
    "raw_encrypted" TEXT,
    "has_media" BOOLEAN NOT NULL DEFAULT false,
    "media_mime_type" TEXT,
    "media_size" INTEGER,
    "wa_message_id" TEXT,
    "sender_jid" TEXT,
    "sender_name" TEXT,
    "source" "message_source",
    "sent_by_user_id" TEXT,
    "reply_to_message_id" TEXT,
    "is_forwarded" BOOLEAN NOT NULL DEFAULT false,
    "template_id" TEXT,
    "status" "message_status",
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "delivered_at" TIMESTAMP(3),
    "read_at" TIMESTAMP(3),
    "played_at" TIMESTAMP(3),
    "failed_at" TIMESTAMP(3),
    "error_code" INTEGER,
    "error_reason" TEXT,
    "error_details" TEXT,
    "pricing_category" TEXT,
    "pricing_type" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reply_notice" (
    "message_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "announced_at" TIMESTAMP(3),
    "reserved_until" TIMESTAMP(3),
    "dismissed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reply_notice_pkey" PRIMARY KEY ("message_id")
);

-- CreateTable
CREATE TABLE "outbox_message" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "source" "outbox_source" NOT NULL DEFAULT 'dashboard',
    "sent_by_user_id" TEXT,
    "to_jid" TEXT NOT NULL,
    "type" "outbox_message_type" NOT NULL,
    "content_encrypted" TEXT NOT NULL,
    "is_first_contact" BOOLEAN NOT NULL DEFAULT false,
    "status" "message_status" NOT NULL DEFAULT 'PENDING',
    "failure_reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "send_after" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "wa_message_id" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outbox_message_pkey" PRIMARY KEY ("id")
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

-- CreateTable
CREATE TABLE "alert" (
    "key" TEXT NOT NULL,
    "device_id" TEXT,
    "kind" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notify_at" TIMESTAMP(3) NOT NULL,
    "told_kind" TEXT,
    "resolved_at" TIMESTAMP(3),
    "told_at" TIMESTAMP(3),
    "attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "whatsapp_official_account" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "waba_id" TEXT NOT NULL,
    "token_encrypted" TEXT NOT NULL,
    "token_expires_at" TIMESTAMP(3),
    "token_checked_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_official_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_whatsapp_official" (
    "device_id" TEXT NOT NULL,
    "type" "device_type" NOT NULL DEFAULT 'WHATSAPP_OFFICIAL',
    "official_account_id" TEXT NOT NULL,
    "phone_number_id" TEXT NOT NULL,
    "display_phone_number" TEXT NOT NULL,
    "verified_name" TEXT,
    "quality_rating" TEXT,
    "status" "official_device_status" NOT NULL DEFAULT 'PENDING_WEBHOOK',
    "status_reason" TEXT,
    "status_changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "first_webhook_at" TIMESTAMP(3),
    "health_checked_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_whatsapp_official_pkey" PRIMARY KEY ("device_id")
);

-- CreateTable
CREATE TABLE "whatsapp_official_webhook_event" (
    "id" TEXT NOT NULL,
    "body_sha256" TEXT NOT NULL,
    "payload_encrypted" TEXT NOT NULL,
    "status" "official_webhook_event_status" NOT NULL DEFAULT 'PENDING',
    "announced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),

    CONSTRAINT "whatsapp_official_webhook_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_official_outbox" (
    "id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "request_encrypted" TEXT NOT NULL,
    "status" "message_status" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "send_after" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_until" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_official_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_template" (
    "id" TEXT NOT NULL,
    "official_account_id" TEXT NOT NULL,
    "meta_template_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "quality" TEXT,
    "rejected_reason" TEXT,
    "parameter_format" TEXT NOT NULL,
    "components" JSONB NOT NULL,
    "last_sync_id" TEXT,
    "removed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "message_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_template_sync" (
    "id" TEXT NOT NULL,
    "official_account_id" TEXT NOT NULL,
    "status" "template_sync_status" NOT NULL DEFAULT 'RUNNING',
    "total_pages" INTEGER,
    "saved_templates" INTEGER NOT NULL DEFAULT 0,
    "error_reason" TEXT,
    "announced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "message_template_sync_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_template_sync_page" (
    "sync_id" TEXT NOT NULL,
    "page" INTEGER NOT NULL,
    "templates" JSONB NOT NULL,
    "next_cursor" TEXT,
    "saved_at" TIMESTAMP(3),

    CONSTRAINT "message_template_sync_page_pkey" PRIMARY KEY ("sync_id","page")
);

-- CreateTable
CREATE TABLE "queue_dead_letter" (
    "id" TEXT NOT NULL,
    "queue" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "error_kind" TEXT NOT NULL,
    "error_message" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "status" "dead_letter_status" NOT NULL DEFAULT 'OPEN',
    "redrive_count" INTEGER NOT NULL DEFAULT 0,
    "first_failed_at" TIMESTAMP(3) NOT NULL,
    "last_failed_at" TIMESTAMP(3) NOT NULL,
    "redriven_at" TIMESTAMP(3),
    "resolved_at" TIMESTAMP(3),
    "resolution_note" TEXT,

    CONSTRAINT "queue_dead_letter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "api_token_token_hash_key" ON "api_token"("token_hash");

-- CreateIndex
CREATE INDEX "api_token_account_id_idx" ON "api_token"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "user_google_id_key" ON "user"("google_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_refresh_token_hash_key" ON "user"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "user_account_id_idx" ON "user"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_token_token_hash_key" ON "password_reset_token"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_token_user_id_idx" ON "password_reset_token"("user_id");

-- CreateIndex
CREATE INDEX "email_verification_pin_user_id_idx" ON "email_verification_pin"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_account_id_name_key" ON "device"("account_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "device_id_type_key" ON "device"("id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "device_whatsapp_wa_jid_key" ON "device_whatsapp"("wa_jid");

-- CreateIndex
CREATE INDEX "device_whatsapp_status_idx" ON "device_whatsapp"("status");

-- CreateIndex
CREATE UNIQUE INDEX "device_whatsapp_device_id_type_key" ON "device_whatsapp"("device_id", "type");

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
CREATE INDEX "chat_account_id_last_message_at_idx" ON "chat"("account_id", "last_message_at");

-- CreateIndex
CREATE UNIQUE INDEX "chat_device_id_jid_key" ON "chat"("device_id", "jid");

-- CreateIndex
CREATE UNIQUE INDEX "chat_device_id_bsuid_key" ON "chat"("device_id", "bsuid");

-- CreateIndex
CREATE INDEX "message_chat_id_occurred_at_id_idx" ON "message"("chat_id", "occurred_at", "id");

-- CreateIndex
CREATE INDEX "message_device_id_occurred_at_id_idx" ON "message"("device_id", "occurred_at", "id");

-- CreateIndex
CREATE INDEX "message_device_id_wa_message_id_idx" ON "message"("device_id", "wa_message_id");

-- CreateIndex
CREATE INDEX "message_account_id_idx" ON "message"("account_id");

-- CreateIndex
CREATE INDEX "message_created_at_idx" ON "message"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "message_chat_id_wa_message_id_key" ON "message"("chat_id", "wa_message_id");

-- CreateIndex
CREATE INDEX "reply_notice_device_id_idx" ON "reply_notice"("device_id");

-- CreateIndex
CREATE INDEX "reply_notice_created_at_idx" ON "reply_notice"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_message_wa_message_id_key" ON "outbox_message"("wa_message_id");

-- CreateIndex
CREATE INDEX "outbox_message_device_id_status_send_after_idx" ON "outbox_message"("device_id", "status", "send_after");

-- CreateIndex
CREATE INDEX "outbox_message_device_id_to_jid_created_at_idx" ON "outbox_message"("device_id", "to_jid", "created_at");

-- CreateIndex
CREATE INDEX "outbox_message_expires_at_idx" ON "outbox_message"("expires_at");

-- CreateIndex
CREATE INDEX "outbox_message_created_at_idx" ON "outbox_message"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_message_device_id_idempotency_key_key" ON "outbox_message"("device_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "webhook_delivery_status_device_id_hook_event_seq_idx" ON "webhook_delivery"("status", "device_id", "hook", "event_seq");

-- CreateIndex
CREATE INDEX "webhook_delivery_device_id_status_created_at_idx" ON "webhook_delivery"("device_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "webhook_delivery_created_at_idx" ON "webhook_delivery"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_delivery_device_id_event_seq_hook_key" ON "webhook_delivery"("device_id", "event_seq", "hook");

-- CreateIndex
CREATE INDEX "alert_device_id_idx" ON "alert"("device_id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_official_account_waba_id_key" ON "whatsapp_official_account"("waba_id");

-- CreateIndex
CREATE INDEX "whatsapp_official_account_account_id_idx" ON "whatsapp_official_account"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_whatsapp_official_phone_number_id_key" ON "device_whatsapp_official"("phone_number_id");

-- CreateIndex
CREATE INDEX "device_whatsapp_official_official_account_id_idx" ON "device_whatsapp_official"("official_account_id");

-- CreateIndex
CREATE INDEX "device_whatsapp_official_health_checked_at_idx" ON "device_whatsapp_official"("health_checked_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_whatsapp_official_device_id_type_key" ON "device_whatsapp_official"("device_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_official_webhook_event_body_sha256_key" ON "whatsapp_official_webhook_event"("body_sha256");

-- CreateIndex
CREATE INDEX "whatsapp_official_webhook_event_status_announced_at_idx" ON "whatsapp_official_webhook_event"("status", "announced_at");

-- CreateIndex
CREATE INDEX "whatsapp_official_webhook_event_received_at_idx" ON "whatsapp_official_webhook_event"("received_at");

-- CreateIndex
CREATE INDEX "whatsapp_official_outbox_chat_id_idx" ON "whatsapp_official_outbox"("chat_id");

-- CreateIndex
CREATE INDEX "whatsapp_official_outbox_status_send_after_idx" ON "whatsapp_official_outbox"("status", "send_after");

-- CreateIndex
CREATE INDEX "whatsapp_official_outbox_created_at_idx" ON "whatsapp_official_outbox"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_official_outbox_device_id_idempotency_key_key" ON "whatsapp_official_outbox"("device_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "message_template_official_account_id_name_language_idx" ON "message_template"("official_account_id", "name", "language");

-- CreateIndex
CREATE UNIQUE INDEX "message_template_official_account_id_meta_template_id_key" ON "message_template"("official_account_id", "meta_template_id");

-- CreateIndex
CREATE INDEX "message_template_sync_official_account_id_started_at_idx" ON "message_template_sync"("official_account_id", "started_at");

-- CreateIndex
CREATE INDEX "message_template_sync_status_announced_at_idx" ON "message_template_sync"("status", "announced_at");

-- CreateIndex
CREATE INDEX "queue_dead_letter_status_queue_last_failed_at_idx" ON "queue_dead_letter"("status", "queue", "last_failed_at");

-- CreateIndex
CREATE UNIQUE INDEX "queue_dead_letter_queue_job_id_key" ON "queue_dead_letter"("queue", "job_id");

-- AddForeignKey
ALTER TABLE "api_token" ADD CONSTRAINT "api_token_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_token" ADD CONSTRAINT "password_reset_token_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_verification_pin" ADD CONSTRAINT "email_verification_pin_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device" ADD CONSTRAINT "device_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_whatsapp" ADD CONSTRAINT "device_whatsapp_device_id_type_fkey" FOREIGN KEY ("device_id", "type") REFERENCES "device"("id", "type") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_webhook_settings" ADD CONSTRAINT "device_webhook_settings_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_webhook" ADD CONSTRAINT "device_webhook_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_connection_log" ADD CONSTRAINT "device_connection_log_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_event_stream" ADD CONSTRAINT "device_event_stream_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_event" ADD CONSTRAINT "device_event_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat" ADD CONSTRAINT "chat_device_id_type_fkey" FOREIGN KEY ("device_id", "type") REFERENCES "device"("id", "type") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message" ADD CONSTRAINT "message_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_notice" ADD CONSTRAINT "reply_notice_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbox_message" ADD CONSTRAINT "outbox_message_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_official_account" ADD CONSTRAINT "whatsapp_official_account_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_whatsapp_official" ADD CONSTRAINT "device_whatsapp_official_device_id_type_fkey" FOREIGN KEY ("device_id", "type") REFERENCES "device"("id", "type") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_whatsapp_official" ADD CONSTRAINT "device_whatsapp_official_official_account_id_fkey" FOREIGN KEY ("official_account_id") REFERENCES "whatsapp_official_account"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_official_outbox" ADD CONSTRAINT "whatsapp_official_outbox_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_official_outbox" ADD CONSTRAINT "whatsapp_official_outbox_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_template" ADD CONSTRAINT "message_template_official_account_id_fkey" FOREIGN KEY ("official_account_id") REFERENCES "whatsapp_official_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_template_sync" ADD CONSTRAINT "message_template_sync_official_account_id_fkey" FOREIGN KEY ("official_account_id") REFERENCES "whatsapp_official_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_template_sync_page" ADD CONSTRAINT "message_template_sync_page_sync_id_fkey" FOREIGN KEY ("sync_id") REFERENCES "message_template_sync"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================
-- What Prisma cannot express. No later diff recreates any of it.
-- ============================================================

-- A token always has at least one scope, and only known ones. A typo must not
-- create a token that silently can do nothing (or, one day, more than intended).
ALTER TABLE "api_token" ADD CONSTRAINT "api_token_scopes_chk" CHECK (
  "scopes" IS NOT NULL AND cardinality("scopes") > 0 AND "scopes" <@ ARRAY['read', 'send']::TEXT[]
);

-- With the foreign keys on (device_id, type), a device can only have the details
-- of its own type.
ALTER TABLE "device_whatsapp" ADD CONSTRAINT "device_whatsapp_type_chk" CHECK ("type" = 'WHATSAPP');
ALTER TABLE "device_whatsapp_official" ADD CONSTRAINT "device_whatsapp_official_type_chk" CHECK ("type" = 'WHATSAPP_OFFICIAL');

-- The same limits as `WAITING_LIMITS`, in @pingo/shared-types: outside of them,
-- the agent could be called every time.
ALTER TABLE "device_webhook_settings" ADD CONSTRAINT "device_webhook_settings_limits_chk" CHECK (
  "waiting_max_chats" BETWEEN 1 AND 100
  AND "waiting_max_wait_minutes" BETWEEN 1 AND 1440
  AND "waiting_messages_per_chat" BETWEEN 1 AND 50
);

-- Each type of chat has its own identities. Only an official one has a window.
ALTER TABLE "chat" ADD CONSTRAINT "chat_identity_chk" CHECK (
  CASE "type"
    WHEN 'WHATSAPP' THEN
      "jid" IS NOT NULL AND "bsuid" IS NULL AND "username" IS NULL AND "close_window_at" IS NULL
    ELSE
      "jid" IS NULL AND NOT "is_group" AND ("bsuid" IS NOT NULL OR "phone" IS NOT NULL)
  END
);

-- An unofficial person can have two chats with one phone, until the connector
-- merges them. An official one never can.
CREATE UNIQUE INDEX "chat_official_phone_key" ON "chat" ("device_id", "phone") WHERE "type" = 'WHATSAPP_OFFICIAL';

-- Only what we sent has a status, a source and a sender, and only what we send
-- can still be without the provider's id. A held message is not in the chat yet.
ALTER TABLE "message" ADD CONSTRAINT "message_outbound_chk" CHECK (
  CASE "type"
    WHEN 'OUTBOUND' THEN "status" IS DISTINCT FROM 'HELD'
    ELSE "status" IS NULL AND "source" IS NULL AND "sent_by_user_id" IS NULL AND "wa_message_id" IS NOT NULL
  END
);

-- An error belongs to a message that failed, or to one that arrived broken.
ALTER TABLE "message" ADD CONSTRAINT "message_error_chk" CHECK (
  ("error_code" IS NULL AND "error_reason" IS NULL AND "error_details" IS NULL)
  OR "type" = 'INBOUND'
  OR "status" = 'FAILED'
);

ALTER TABLE "message" ADD CONSTRAINT "message_template_chk" CHECK (
  "template_id" IS NULL OR "content_type" = 'template'
);

-- The sweep and every send look for the oldest open one of a chat. Almost all of
-- the rows are over, and this index does not have them.
CREATE INDEX "whatsapp_official_outbox_open_idx" ON "whatsapp_official_outbox" ("chat_id", "created_at", "id") WHERE "status" IN ('PENDING', 'SENDING');

-- Two imports at once would each mark as removed what the other one saved.
CREATE UNIQUE INDEX "message_template_sync_running_key" ON "message_template_sync" ("official_account_id") WHERE "status" = 'RUNNING';

ALTER TABLE "queue_dead_letter" ADD CONSTRAINT "queue_dead_letter_note_chk" CHECK (
  "status" <> 'DISCARDED' OR "resolution_note" IS NOT NULL
);

-- The newest message of each chat, copied to the chat, and how many received
-- ones are unread. It lives here, and not in the code, because two programs
-- write "message" (the connector and the API), and both must be right in the
-- same transaction as the message. The order is the one the API reads in:
-- "occurred_at", then "id".
--
-- Postgres does not check the columns inside a function: a migration that
-- renames or drops one of them must also replace this function, or no message
-- can be saved any more. A new way to change another copied column of a message
-- also has to be added to the trigger.
--
-- "occurredAt" has a fixed width and is in UTC, so it is compared as text. SET
-- search_path keeps it working whatever the session has (a restore has none).
CREATE FUNCTION "message_snapshot"(m "message") RETURNS jsonb
LANGUAGE sql STABLE
SET search_path FROM CURRENT
AS $$
  SELECT jsonb_build_object(
    'id', m."id",
    'type', m."type",
    'contentType', m."content_type",
    'senderName', m."sender_name",
    'status', m."status",
    'contentEncrypted', m."content_encrypted",
    'occurredAt', to_char(m."occurred_at", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'errorCode', m."error_code",
    'errorReason', m."error_reason"
  );
$$;

CREATE FUNCTION "message_is_unread"(m "message") RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT m."type" = 'INBOUND' AND m."read_at" IS NULL
    AND m."content_type" NOT IN ('reaction', 'system');
$$;

CREATE FUNCTION "message_sync_chat"() RETURNS trigger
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
  -- same message passes the comparison, so its new state is copied.
  IF TG_OP <> 'DELETE' THEN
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
        ORDER BY m."occurred_at" DESC, m."id" DESC
        LIMIT 1
      )
      WHERE "id" = OLD."chat_id";
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER "message_sync_chat"
AFTER INSERT OR DELETE OR UPDATE OF "status", "chat_id", "read_at", "content_encrypted", "error_code", "error_reason" ON "message"
FOR EACH ROW EXECUTE FUNCTION "message_sync_chat"();
