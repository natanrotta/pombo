-- F5: a chat can be deleted from the dashboard ("Apagar conversa"). It is a
-- soft delete: the row, its messages and its contact stay, so lookups by
-- identity (a send, the connector's and the webhooks' saves) still find the
-- one chat of the person; every list, search and count leaves it out
-- (`deleted_at IS NULL`). Any new message, in or out, brings it back with its
-- history.

-- AlterTable
ALTER TABLE "chat" ADD COLUMN     "deleted_at" TIMESTAMP(3);

-- The tabs read from their partial index only if its predicate is in the
-- query: each one now also leaves the deleted chats out, as the inbox does.
-- `chat_account_id_last_message_at_id_idx` is modeled by Prisma and stays as
-- it is: a deleted chat is rare, and skipping it on the scan costs nothing.
DROP INDEX "chat_unread_idx";
DROP INDEX "chat_waiting_idx";
CREATE INDEX "chat_unread_idx" ON "chat"("account_id", "last_message_at" DESC, "id" DESC)
  WHERE "unread_count" > 0 AND "deleted_at" IS NULL;
CREATE INDEX "chat_waiting_idx" ON "chat"("account_id", "last_message_at" DESC, "id" DESC)
  WHERE "waiting_since" IS NOT NULL AND "deleted_at" IS NULL;
-- The "Grupos" tab (F4) had none.
CREATE INDEX "chat_groups_idx" ON "chat"("account_id", "last_message_at" DESC, "id" DESC)
  WHERE "is_group" AND "deleted_at" IS NULL;

-- A new message brings a deleted chat back, whoever wrote it (the connector,
-- the official and Instagram webhooks and queues): one place, in the same
-- transaction as the message, after it, as `message_sync_chat` locks the chat.
-- A reaction is no message, and the history that a sync imports is old: neither
-- brings it back.
CREATE FUNCTION message_revive_chat() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  IF current_setting('pingo.history_import', true) = 'on' THEN
    RETURN NULL;
  END IF;
  UPDATE "chat" SET "deleted_at" = NULL
  WHERE "id" = NEW."chat_id" AND "deleted_at" IS NOT NULL;
  RETURN NULL;
END $$;

CREATE TRIGGER "message_revive_chat"
AFTER INSERT ON "message"
FOR EACH ROW WHEN (NEW."content_type" <> 'reaction')
EXECUTE FUNCTION message_revive_chat();

-- The dashboard hears a chat that was deleted or came back: the list takes it
-- out or puts it in, and the summary counts again. As in
-- 20261203120400_live_events, plus `deleted_at`.
DROP TRIGGER "chat_live" ON "chat";
CREATE TRIGGER "chat_live"
  AFTER UPDATE OF unread_count, name, username, avatar_key, deleted_at ON chat
  FOR EACH ROW WHEN (
    NEW.unread_count < OLD.unread_count
    OR OLD.name IS DISTINCT FROM NEW.name
    OR OLD.username IS DISTINCT FROM NEW.username
    OR OLD.avatar_key IS DISTINCT FROM NEW.avatar_key
    OR (OLD.deleted_at IS NULL) <> (NEW.deleted_at IS NULL))
  EXECUTE FUNCTION chat_live();

-- Every private chat has its contact. Until now only a new chat got one: a
-- private chat whose contact went away (`ON DELETE SET NULL`), or a group that
-- turned out to be a person, stayed without one. Now any change of such a chat
-- creates it. A group keeps none. As in 20261203120000_unified_content_and_contacts,
-- plus the repair.
CREATE OR REPLACE FUNCTION "chat_link_contact"() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
  "new_contact_id" text;
BEGIN
  IF TG_OP = 'INSERT' OR NEW."contact_id" IS NULL THEN
    INSERT INTO "contact" ("account_id", "device_id", "type", "phone", "jid", "bsuid", "igsid", "username", "name")
    VALUES (NEW."account_id", NEW."device_id", NEW."type", NEW."phone", NEW."jid", NEW."bsuid", NEW."igsid", NEW."username", NEW."name")
    RETURNING "id" INTO "new_contact_id";
    -- Touches no column of the identity, and the contact is set: neither
    -- UPDATE trigger runs again.
    UPDATE "chat" SET "contact_id" = "new_contact_id" WHERE "id" = NEW."id";
    RETURN NULL;
  END IF;

  -- What the chat learned about the person. A chat that forgets something (a
  -- merge) does not make the contact forget it.
  UPDATE "contact"
  SET "phone" = COALESCE(NEW."phone", "phone"),
      "jid" = COALESCE(NEW."jid", "jid"),
      "bsuid" = COALESCE(NEW."bsuid", "bsuid"),
      "igsid" = COALESCE(NEW."igsid", "igsid"),
      "username" = COALESCE(NEW."username", "username"),
      "name" = COALESCE(NEW."name", "name"),
      "updated_at" = CURRENT_TIMESTAMP
  WHERE "id" = NEW."contact_id";
  RETURN NULL;
END;
$$;

CREATE TRIGGER "chat_repair_contact"
AFTER UPDATE ON "chat"
FOR EACH ROW
WHEN (NOT NEW."is_group" AND NEW."contact_id" IS NULL)
EXECUTE FUNCTION "chat_link_contact"();

-- The private chats that lost their contact before this get it now.
UPDATE "chat" SET "updated_at" = "updated_at"
WHERE NOT "is_group" AND "contact_id" IS NULL;
