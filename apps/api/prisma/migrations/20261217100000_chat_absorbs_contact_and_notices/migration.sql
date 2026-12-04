-- Stage 3 of the simpler inbox: the chat is all there is about a person and
-- about who waits for an answer. `contact` and `reply_notice` go away, and
-- what two triggers did on every stored message moves to the code that stores
-- it (the connector's `trackChat`, the API's `core/database/chat-activity.ts`).
--
-- Prisma does not run a migration in one transaction by itself.
BEGIN;

-- ── The photo of a person lives on the chat ────────────────────────────────
DROP TRIGGER "chat_link_contact_insert" ON "chat";
DROP TRIGGER "chat_link_contact_update" ON "chat";
DROP TRIGGER "chat_repair_contact" ON "chat";
DROP TRIGGER "contact_cleanup" ON "chat";
DROP TRIGGER "contact_avatar_forget" ON "contact";
DROP TRIGGER "contact_avatar_forget_replaced" ON "contact";
DROP TRIGGER "contact_avatar_live" ON "contact";
DROP FUNCTION "chat_link_contact"();
DROP FUNCTION "contact_cleanup"();
DROP FUNCTION "contact_avatar_live"();

-- A private chat had its photo on the contact: it keeps the file.
UPDATE "chat" c
SET "avatar_key" = ct."avatar_key",
    "avatar_checked_at" = ct."avatar_checked_at"
FROM "contact" ct
WHERE c."contact_id" = ct."id" AND NOT c."is_group";

-- The index and the foreign key go with the column.
ALTER TABLE "chat" DROP COLUMN "contact_id";
DROP TABLE "contact";

-- ── Who waits for an answer, per chat ──────────────────────────────────────
-- Each is compared with `message.created_at`: announced up to, reserved until,
-- dismissed up to. The notices of before are not carried over: at worst a chat
-- that waits is announced once more.
ALTER TABLE "chat"
  ADD COLUMN "announced_at" TIMESTAMP(3),
  ADD COLUMN "reserved_until" TIMESTAMP(3),
  ADD COLUMN "dismissed_at" TIMESTAMP(3);

DROP TABLE "reply_notice";
DELETE FROM "maintenance_task" WHERE "name" = 'replyNotices';

-- ── What the writers of `message` now do themselves ────────────────────────
DROP TRIGGER "message_track_chat" ON "message";
DROP TRIGGER "message_track_chat_moved" ON "message";
DROP TRIGGER "message_revive_chat" ON "message";
DROP FUNCTION "message_track_chat"();
DROP FUNCTION "message_revive_chat"();
DROP FUNCTION "chat_waiting_since"(text, timestamp(3));
DROP FUNCTION "message_is_post"(text);

-- The preview of a chat is its newest message by `occurred_at`: a writer that
-- changes it must be heard too. As in 20261210100000_drop_retired_approvals,
-- plus that column.
DROP TRIGGER "message_sync_chat" ON "message";
CREATE TRIGGER "message_sync_chat"
  AFTER INSERT OR DELETE OR UPDATE OF "status", "chat_id", "read_at", "content", "error_code", "error_reason", "deleted_scope", "occurred_at" ON "message"
  FOR EACH ROW EXECUTE FUNCTION message_sync_chat();

-- ── One API of Meta for Instagram ──────────────────────────────────────────
ALTER TABLE "device_instagram" DROP COLUMN "api";
DROP TYPE "instagram_api";

COMMIT;
