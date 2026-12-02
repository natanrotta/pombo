-- A reaction is not a message any more: it is an event on the message it
-- reacts to, kept in "message_reaction", one row per person and message. A
-- removal keeps the row with an empty emoji (a tombstone: no read shows it, the
-- purge deletes it), so a late older reaction cannot bring it back.
--
-- The reactions stored until now become rows of the new table (the newest of
-- each person for each message, and none when that newest one removed it: the
-- history gets no tombstone, since the providers redeliver only for a short
-- while and the old rows are already in order), and leave "message". The trigger "message_sync_chat" puts back, in the preview
-- of each chat, the newest message that is left. The reactions were never
-- unread ("message_is_unread"), so no count changes.
--
-- The value 'reaction' stays in "message_content_type": Postgres cannot drop an
-- enum value without rebuilding the type and every column that uses it. A
-- connector of the previous version still writes such rows until it is
-- replaced: deploy the connector of this version right after the API.
--
-- An outbound reaction still waiting in the official or Instagram queue (their
-- rows cascade from "message") is left as it is, so its send is not lost;
-- neither channel sends reactions, so none is expected.
--
-- Rollback: this cannot be undone in place. Take a backup before deploying
-- (`make backup-now`); the previous image shows no reactions after a rollback.
--
-- Prisma does not run a migration in one transaction by itself.
BEGIN;

CREATE TABLE "message_reaction" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "account_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "target_wa_message_id" TEXT NOT NULL,
    "reactor" TEXT NOT NULL,
    "from_me" BOOLEAN NOT NULL,
    "sender_name" TEXT,
    "emoji" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_reaction_pkey" PRIMARY KEY ("id"),
    -- A removed reaction keeps its row with an empty emoji (a tombstone that
    -- only keeps the order, so a late older reaction cannot bring it back).
    CONSTRAINT "message_reaction_values_chk" CHECK ("reactor" <> '')
);

CREATE INDEX "message_reaction_updated_at_idx" ON "message_reaction"("updated_at");

CREATE UNIQUE INDEX "message_reaction_chat_id_target_wa_message_id_reactor_key" ON "message_reaction"("chat_id", "target_wa_message_id", "reactor");

ALTER TABLE "message_reaction" ADD CONSTRAINT "message_reaction_chat_id_device_id_account_id_fkey" FOREIGN KEY ("chat_id", "device_id", "account_id") REFERENCES "chat"("id", "device_id", "account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A content that is not JSON (nothing writes one) must not stop the migration:
-- that reaction is only lost.
CREATE FUNCTION pg_temp."reaction_of"(content TEXT) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE
AS $$
BEGIN
  RETURN content::jsonb -> 'reaction';
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$$;

-- Who reacted, as the code of this version writes it ("reactor", in
-- schema.prisma).
INSERT INTO "message_reaction"
  ("account_id", "device_id", "chat_id", "target_wa_message_id", "reactor",
   "from_me", "sender_name", "emoji", "occurred_at", "created_at", "updated_at")
SELECT "account_id", "device_id", "chat_id", "target", "reactor",
       "from_me", "sender_name", "emoji", "occurred_at", "created_at", "created_at"
FROM (
  SELECT DISTINCT ON (r."chat_id", r."target", r."reactor") r.*
  FROM (
    SELECT m."id", m."account_id", m."device_id", m."chat_id", m."occurred_at", m."created_at",
           x."reaction" ->> 'targetWaMessageId' AS "target",
           COALESCE(x."reaction" ->> 'emoji', '') AS "emoji",
           m."type" = 'OUTBOUND' AS "from_me",
           COALESCE(m."sender_name", CASE WHEN c."type" = 'INSTAGRAM' THEN c."name" END) AS "sender_name",
           CASE
             WHEN m."type" = 'OUTBOUND' THEN 'me'
             WHEN c."type" = 'WHATSAPP' AND c."is_group" THEN COALESCE(m."sender_jid", c."id")
             WHEN c."type" = 'WHATSAPP' THEN COALESCE(c."jid", c."id")
             WHEN c."type" = 'WHATSAPP_OFFICIAL' THEN COALESCE(c."bsuid", c."phone", c."id")
             ELSE COALESCE(c."igsid", c."id")
           END AS "reactor"
    FROM "message" m
    JOIN "chat" c ON c."id" = m."chat_id"
    -- Once per row: the function opens a subtransaction on each call.
    CROSS JOIN LATERAL (SELECT pg_temp."reaction_of"(m."content") AS "reaction") x
    WHERE m."content_type" = 'reaction'
  ) r
  WHERE r."target" IS NOT NULL AND r."target" <> ''
  ORDER BY r."chat_id", r."target", r."reactor", r."occurred_at" DESC, r."created_at" DESC, r."id" DESC
) newest
-- The newest one removed it: nothing is left.
WHERE "emoji" <> '';

-- "last_message_at" is left as it is: a reaction still moves its chat up.
DELETE FROM "message" m
WHERE m."content_type" = 'reaction'
  AND NOT (m."type" = 'OUTBOUND' AND m."status" IN ('PENDING', 'SENDING'));

COMMIT;
