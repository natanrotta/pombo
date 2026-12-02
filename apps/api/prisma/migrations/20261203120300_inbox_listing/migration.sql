-- The inbox of an account: one list of every device, with tabs and search.

-- Trusted extensions of Postgres itself: the owner of the database can create
-- them. pg_trgm finds a piece of a name; btree_gin puts the account in the
-- same index as the words, so a search reads only its account's rows.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gin;

-- AlterTable
ALTER TABLE "chat" ADD COLUMN     "answered_at" TIMESTAMP(3),
ADD COLUMN     "has_post_messages" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waiting_since" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "chat_account_id_last_message_at_id_idx" ON "chat"("account_id", "last_message_at" DESC, "id" DESC);


-- ── Hand-written: what Prisma cannot model ─────────────────────────────────

-- Lower case and without accents, so "Joao" finds "João". IMMUTABLE, as an
-- index needs; SET search_path keeps it working in a restore, which has none.
CREATE FUNCTION search_fold(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path FROM CURRENT
AS $$
  SELECT translate(lower(value),
    'áàâãäåéèêëíìîïóòôõöúùûüçñý',
    'aaaaaaeeeeiiiiooooouuuucny');
$$;

-- What a person searches a chat by: its name, its number, its username.
CREATE FUNCTION chat_search_text(name text, phone text, username text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path FROM CURRENT
AS $$
  SELECT search_fold(
    coalesce(name, '') || ' ' || coalesce(phone, '') || ' '
    || coalesce(username, ''));
$$;

-- The words of a message (`StoredContent`): its text, the name of its file,
-- of its place or contact, its buttons and what it answers. Null when it has
-- none, or when its content is not JSON (never refused: a message is always
-- saved). `ChatMessage.matches` reads the same fields.
CREATE FUNCTION message_search_text(content text) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE
SET search_path FROM CURRENT
AS $$
DECLARE
  c jsonb;
BEGIN
  IF content IS NULL OR left(content, 1) <> '{' THEN
    RETURN NULL;
  END IF;
  BEGIN
    c := content::jsonb;
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;
  -- Only letters and digits make words, as `searchWords` splits a search:
  -- otherwise "+55", "-1234" and "foo@bar.com" would be words of their own.
  RETURN NULLIF(btrim(regexp_replace(search_fold(concat_ws(' ',
    c ->> 'text',
    c #>> '{media,fileName}',
    c #>> '{location,name}',
    c #>> '{location,address}',
    c #>> '{contact,name}',
    (SELECT string_agg(card ->> 'name', ' ')
     FROM jsonb_array_elements(CASE jsonb_typeof(c -> 'contacts')
       WHEN 'array' THEN c -> 'contacts' ELSE '[]'::jsonb END) card),
    (SELECT string_agg(button ->> 'title', ' ')
     FROM jsonb_array_elements(CASE jsonb_typeof(c #> '{interactive,buttons}')
       WHEN 'array' THEN c #> '{interactive,buttons}' ELSE '[]'::jsonb END) button),
    c #>> '{reply,title}')), '[^[:alnum:]]+', ' ', 'g')), '');
END $$;

CREATE INDEX "chat_search_idx" ON "chat"
  USING gin ("account_id", chat_search_text("name", "phone", "username") gin_trgm_ops);

-- The tabs that hold few chats of many: read straight from their index.
CREATE INDEX "chat_unread_idx" ON "chat"("account_id", "last_message_at" DESC, "id" DESC)
  WHERE "unread_count" > 0;
CREATE INDEX "chat_waiting_idx" ON "chat"("account_id", "last_message_at" DESC, "id" DESC)
  WHERE "waiting_since" IS NOT NULL;

-- A comment or a mention of a post (`comment:…`, `mention:…`, as `instagram`
-- saves them) is public: nobody waits in the direct messages for it, and our
-- public answer is no answer to them. As in the replies module.
CREATE FUNCTION message_is_post(wa_message_id text) RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT coalesce(wa_message_id, '') LIKE 'comment:%'
    OR coalesce(wa_message_id, '') LIKE 'mention:%';
$$;

-- The first message the person sent after `after` that waits for an answer.
-- Read from the index of the chat ("chat_id", "occurred_at", "id").
CREATE FUNCTION chat_waiting_since(chat text, after timestamp(3))
RETURNS timestamp(3)
LANGUAGE sql STABLE
SET search_path FROM CURRENT
AS $$
  SELECT m."occurred_at" FROM "message" m
  WHERE m."chat_id" = chat AND m."occurred_at" > after
    AND m."type" = 'INBOUND'
    AND m."content_type" NOT IN ('reaction', 'system')
    AND NOT message_is_post(m."wa_message_id")
  ORDER BY m."occurred_at", m."id"
  LIMIT 1;
$$;

-- Since when the person waits for an answer: the first message they sent
-- after our last one (`answered_at`). Null when nobody waits. And whether the
-- chat has comments or mentions (the "Mídias" tab, P6). The writers of
-- "message" are the connector and the API, so it lives here, in the same
-- transaction as the message. A message saved late, older than our answer,
-- does not reopen the wait. A failed send still counts as an answer.
CREATE FUNCTION message_track_chat() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
BEGIN
  IF NEW."content_type" IN ('reaction', 'system') THEN
    RETURN NULL;
  END IF;
  IF message_is_post(NEW."wa_message_id") OR NEW."content_type" IN ('comment', 'mention') THEN
    IF NEW."type" = 'INBOUND' THEN
      UPDATE "chat" SET "has_post_messages" = true
      WHERE "id" = NEW."chat_id" AND NOT "has_post_messages";
    END IF;
    IF message_is_post(NEW."wa_message_id") THEN
      RETURN NULL;
    END IF;
  END IF;
  IF NEW."type" = 'INBOUND' THEN
    UPDATE "chat" SET "waiting_since" = NEW."occurred_at"
    WHERE "id" = NEW."chat_id"
      AND ("answered_at" IS NULL OR "answered_at" < NEW."occurred_at")
      AND ("waiting_since" IS NULL OR "waiting_since" > NEW."occurred_at");
  ELSE
    -- A wait that started before this answer moves to the first message the
    -- person sent after it, if any: an answer saved late can come between two.
    UPDATE "chat" SET
      "answered_at" = NEW."occurred_at",
      "waiting_since" = CASE
        WHEN "waiting_since" IS NULL OR "waiting_since" > NEW."occurred_at"
          THEN "waiting_since"
        ELSE chat_waiting_since(NEW."chat_id", NEW."occurred_at") END
    WHERE "id" = NEW."chat_id"
      AND ("answered_at" IS NULL OR "answered_at" < NEW."occurred_at");
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER "message_track_chat"
AFTER INSERT ON "message"
FOR EACH ROW EXECUTE FUNCTION message_track_chat();

-- Two chats of the same person become one (the connector, `whatsapp-official`
-- and `instagram` move the messages, then delete the old chat): each message
-- that arrives counts in the chat that keeps it, as if it were new.
CREATE TRIGGER "message_track_chat_moved"
AFTER UPDATE OF "chat_id" ON "message"
FOR EACH ROW WHEN (OLD."chat_id" IS DISTINCT FROM NEW."chat_id")
EXECUTE FUNCTION message_track_chat();

-- The chats that exist are filled by the next migration, in a transaction of
-- its own: here, the lock that the trigger takes on "message" (it blocks
-- every write) lasts only as long as creating it.
