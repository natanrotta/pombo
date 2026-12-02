-- The comments and mentions of Instagram enter the chats: each one is also a
-- message of the chat of who wrote it, found by @username. A person who never
-- wrote in a direct message has a chat with only a username, until a chat of
-- their direct messages learns that username and takes it over.
--
-- Every change only adds or relaxes something: the previous version still runs
-- on this schema. Rollback: delete the chats with no igsid (their messages go
-- with them), restore the previous "chat_identity_chk" and drop the column and
-- the indexes; the shares and story mentions below can go back to 'interactive'.
--
-- Prisma does not run a migration in one transaction by itself.
BEGIN;

-- AlterTable
ALTER TABLE "instagram_interaction" ADD COLUMN "message_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "instagram_interaction_message_id_key" ON "instagram_interaction"("message_id");

-- AddForeignKey
ALTER TABLE "instagram_interaction" ADD CONSTRAINT "instagram_interaction_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "message"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================
-- What Prisma cannot express. No later diff recreates any of it.
-- ============================================================

-- An Instagram chat is known by the person's id in direct messages or, before
-- they ever wrote there, by their username only.
ALTER TABLE "chat" DROP CONSTRAINT "chat_identity_chk";
ALTER TABLE "chat" ADD CONSTRAINT "chat_identity_chk" CHECK (
  CASE "type"
    WHEN 'WHATSAPP' THEN
      "jid" IS NOT NULL AND "bsuid" IS NULL AND "igsid" IS NULL AND "username" IS NULL AND "close_window_at" IS NULL
    WHEN 'WHATSAPP_OFFICIAL' THEN
      "jid" IS NULL AND "igsid" IS NULL AND NOT "is_group" AND ("bsuid" IS NOT NULL OR "phone" IS NOT NULL)
    WHEN 'INSTAGRAM' THEN
      ("igsid" IS NOT NULL OR "username" IS NOT NULL) AND "jid" IS NULL AND "bsuid" IS NULL AND "phone" IS NULL AND NOT "is_group"
    -- A new type of device has no chats until its rule is written here.
    ELSE false
  END
);

-- One chat with only a username per person and device. Instagram's usernames
-- are case-insensitive.
CREATE UNIQUE INDEX "chat_instagram_username_key" ON "chat" ("device_id", lower("username")) WHERE "type" = 'INSTAGRAM' AND "igsid" IS NULL;

-- Every comment and mention looks for the chat of its username, a chat of
-- direct messages included (`resolveUsernameChat`).
CREATE INDEX "chat_instagram_username_idx" ON "chat" ("device_id", lower("username")) WHERE "type" = 'INSTAGRAM';

-- What a person shared in a direct message was saved as 'interactive'. It is a
-- 'share' now (a story mention, a 'mention'), with the file that the bubble
-- shows: its URL is already in "raw". A content that is not JSON (nothing
-- writes one) stays as it is.
CREATE FUNCTION pg_temp."instagram_context_of"(content TEXT) RETURNS text
LANGUAGE plpgsql IMMUTABLE
AS $$
BEGIN
  RETURN content::jsonb -> 'instagram' ->> 'context';
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$$;

UPDATE "message" m
SET "content_type" = CASE pg_temp."instagram_context_of"(m."content")
      WHEN 'story_mention' THEN 'mention'::"message_content_type"
      ELSE 'share'::"message_content_type"
    END,
    "content" = (m."content"::jsonb || '{"media": {}}'::jsonb)::text
FROM "chat" c
WHERE c."id" = m."chat_id"
  AND c."type" = 'INSTAGRAM'
  AND m."content_type" = 'interactive'
  AND m."deleted_at" IS NULL
  AND pg_temp."instagram_context_of"(m."content") IN ('share', 'story_mention');

COMMIT;
