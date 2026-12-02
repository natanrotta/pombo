-- E10: an official number reacts. Its queue ("whatsapp_official_outbox") is one
-- row per "message", so a reaction it sends has a row of type 'reaction' that
-- carries its status. The reaction itself is shown on its target, from
-- "message_reaction", once Meta takes it: that row is never listed, and it is
-- never the preview of its chat. Only these rows have the type now (the
-- reactions of before left "message" in 20261202120100_message_reactions).
--
-- The preview and the live stream change here; the unread count and the wait
-- already skip the type ("message_is_unread", "message_track_chat"). The API
-- reads leave it out with `@core/database/reaction-carrier`.
CREATE OR REPLACE FUNCTION "message_sync_chat"() RETURNS trigger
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
  -- same message passes the comparison, so its new state is copied. A
  -- reaction is never the preview.
  IF TG_OP <> 'DELETE' AND NEW."content_type" <> 'reaction' THEN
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
          AND m."content_type" <> 'reaction'
        ORDER BY m."occurred_at" DESC, m."id" DESC
        LIMIT 1
      )
      WHERE "id" = OLD."chat_id";
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- Nor does the dashboard's live stream hear it: the reaction tells, from
-- "message_reaction" ("message_reaction_live"). As in 20261203120400_live_events
-- but for the first IF.
CREATE OR REPLACE FUNCTION message_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.content_type = 'reaction' THEN
    RETURN NULL;
  END IF;
  PERFORM live_event(
    NEW.account_id,
    CASE TG_OP WHEN 'INSERT' THEN 'message.created' ELSE 'message.updated' END,
    NEW.device_id, NEW.chat_id, NEW.id);
  RETURN NULL;
END $$;
