-- The waiting state of the chats that existed before the trigger
-- `message_track_chat` (previous migration). It runs after the trigger, so a
-- message written meanwhile is counted by one or the other, and it only moves
-- the state the way the trigger does (never back): it reads "message" without
-- blocking its writers.
UPDATE "chat" c SET
  "answered_at" = GREATEST(c."answered_at", s."answered_at"),
  "has_post_messages" = c."has_post_messages" OR s."has_post_messages"
FROM (
  SELECT m."chat_id",
    max(m."occurred_at") FILTER (
      WHERE m."type" = 'OUTBOUND' AND NOT message_is_post(m."wa_message_id")) AS "answered_at",
    bool_or(m."type" = 'INBOUND'
      AND (message_is_post(m."wa_message_id") OR m."content_type" IN ('comment', 'mention')))
      AS "has_post_messages"
  FROM "message" m
  WHERE m."content_type" NOT IN ('reaction', 'system')
  GROUP BY m."chat_id"
) s
WHERE c."id" = s."chat_id";

UPDATE "chat" c SET "waiting_since" = LEAST(c."waiting_since", s."waiting_since")
FROM (
  SELECT m."chat_id", min(m."occurred_at") AS "waiting_since"
  FROM "message" m
  JOIN "chat" c2 ON c2."id" = m."chat_id"
  WHERE m."type" = 'INBOUND'
    AND m."content_type" NOT IN ('reaction', 'system')
    AND NOT message_is_post(m."wa_message_id")
    AND (c2."answered_at" IS NULL OR m."occurred_at" > c2."answered_at")
  GROUP BY m."chat_id"
) s
WHERE c."id" = s."chat_id";
