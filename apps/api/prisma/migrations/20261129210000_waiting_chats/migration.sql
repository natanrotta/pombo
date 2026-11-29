-- The webhook that wakes an agent once for many chats. Additive: an API from
-- before this migration keeps working, and the connector does not use any of it.
ALTER TABLE "device"
  ADD COLUMN "webhook_on_waiting_url" TEXT,
  ADD COLUMN "webhook_on_waiting_secret" TEXT,
  ADD COLUMN "waiting_since" TIMESTAMP(3),
  ADD COLUMN "waiting_max_chats" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "waiting_max_wait_minutes" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN "waiting_messages_per_chat" INTEGER NOT NULL DEFAULT 15;

-- Prisma cannot express a CHECK. The same limits as `WAITING_LIMITS`, in
-- @pingo/shared-types: outside of them, the agent could be called every time.
ALTER TABLE "device" ADD CONSTRAINT "device_waiting_limits_chk" CHECK (
  "waiting_max_chats" BETWEEN 1 AND 100
  AND "waiting_max_wait_minutes" BETWEEN 1 AND 1440
  AND "waiting_messages_per_chat" BETWEEN 1 AND 50
);

-- No foreign key to "message" or "chat": it would lock rows that the connector
-- needs, and a save that fails makes it reconnect. The purge removes the rows.
CREATE TABLE "reply_notice" (
    "message_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "announced_at" TIMESTAMP(3),
    "reserved_until" TIMESTAMP(3),
    "dismissed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reply_notice_pkey" PRIMARY KEY ("message_id")
);

CREATE INDEX "reply_notice_device_id_idx" ON "reply_notice"("device_id");
CREATE INDEX "reply_notice_created_at_idx" ON "reply_notice"("created_at");

ALTER TABLE "reply_notice" ADD CONSTRAINT "reply_notice_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
