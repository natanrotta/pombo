-- The newest message of each chat, copied to the chat: the list of chats no
-- longer reads "message". Additive: an API or a connector from before this
-- migration keeps working, and the trigger keeps the copy right for it too.
ALTER TABLE "chat"
  ADD COLUMN "last_message_id" TEXT,
  ADD COLUMN "last_message_type" TEXT,
  ADD COLUMN "last_message_from_me" BOOLEAN,
  ADD COLUMN "last_message_sender_name" TEXT,
  ADD COLUMN "last_message_status" "message_status",
  ADD COLUMN "last_message_content_encrypted" TEXT,
  ADD COLUMN "last_message_sent_at" TIMESTAMP(3);

-- Prisma cannot express a trigger. It lives here, and not in the code, because
-- two programs write "message" (the connector saves, the API deletes), and the
-- copy must be right in the same transaction as the message. The order is the
-- one the API reads in: "sent_at", then "id".
--
-- Postgres does not check the columns inside a function: a migration that
-- renames or drops one of them must also replace this function, or no message
-- can be saved any more.
--
-- SET search_path keeps it working whatever the session has (a restore has
-- none).
CREATE FUNCTION "message_sync_chat"() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
BEGIN
  -- A new message, a new status, or a chat that moved to another JID. The same
  -- message passes the comparison, so its new status is copied.
  IF TG_OP <> 'DELETE' THEN
    UPDATE "chat"
    SET "last_message_id" = NEW."id",
        "last_message_type" = NEW."type",
        "last_message_from_me" = NEW."from_me",
        "last_message_sender_name" = NEW."sender_name",
        "last_message_status" = NEW."status",
        "last_message_content_encrypted" = NEW."content_encrypted",
        "last_message_sent_at" = NEW."sent_at"
    WHERE "device_id" = NEW."device_id"
      AND "jid" = NEW."chat_jid"
      AND ("last_message_id" IS NULL
        OR ("last_message_sent_at", "last_message_id") <= (NEW."sent_at", NEW."id"));
  END IF;

  -- The newest one left its chat: the newest of the others takes its place.
  IF TG_OP = 'DELETE' OR OLD."chat_jid" <> NEW."chat_jid" THEN
    -- The lock comes first, in its own statement: the next one then sees a
    -- message that was saved while this one waited.
    PERFORM 1 FROM "chat"
    WHERE "device_id" = OLD."device_id"
      AND "jid" = OLD."chat_jid"
      AND "last_message_id" = OLD."id"
    FOR UPDATE;

    IF FOUND THEN
      UPDATE "chat"
      SET ("last_message_id", "last_message_type", "last_message_from_me",
           "last_message_sender_name", "last_message_status",
           "last_message_content_encrypted", "last_message_sent_at") = (
        SELECT m."id", m."type", m."from_me", m."sender_name", m."status",
               m."content_encrypted", m."sent_at"
        FROM "message" m
        WHERE m."device_id" = OLD."device_id" AND m."chat_jid" = OLD."chat_jid"
        ORDER BY m."sent_at" DESC, m."id" DESC
        LIMIT 1
      )
      WHERE "device_id" = OLD."device_id" AND "jid" = OLD."chat_jid";
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- "read_at" is not here: marking a chat as read changes nothing in the copy.
CREATE TRIGGER "message_sync_chat"
AFTER INSERT OR DELETE OR UPDATE OF "status", "chat_jid" ON "message"
FOR EACH ROW EXECUTE FUNCTION "message_sync_chat"();

-- What is already stored. The trigger comes first, and its lock on "message"
-- holds new messages until this commits, so none is missed. That lock is also
-- why this must be fast: one index lookup per chat, which never reads the large
-- "raw_encrypted".
UPDATE "chat" c
SET ("last_message_id", "last_message_type", "last_message_from_me",
     "last_message_sender_name", "last_message_status",
     "last_message_content_encrypted", "last_message_sent_at") = (
  SELECT m."id", m."type", m."from_me", m."sender_name", m."status",
         m."content_encrypted", m."sent_at"
  FROM "message" m
  WHERE m."device_id" = c."device_id" AND m."chat_jid" = c."jid"
  ORDER BY m."sent_at" DESC, m."id" DESC
  LIMIT 1
);
