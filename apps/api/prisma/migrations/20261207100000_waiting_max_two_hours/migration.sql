-- The longest wait of the chats-waiting notice is now 2 hours (D12), the same
-- as `WAITING_LIMITS` in @pingo/shared-types. The databases start empty for the
-- rebuild, so no row holds a longer one: only the CHECK changes.
ALTER TABLE "device" DROP CONSTRAINT "device_waiting_limits_chk";

ALTER TABLE "device" ADD CONSTRAINT "device_waiting_limits_chk" CHECK (
  "waiting_max_chats" BETWEEN 1 AND 100
  AND "waiting_max_wait_minutes" BETWEEN 1 AND 120
  AND "waiting_messages_per_chat" BETWEEN 1 AND 50
);
