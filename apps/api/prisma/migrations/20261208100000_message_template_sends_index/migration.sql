-- The sends of each template in the last 30 days (the list of templates), by
-- account, read from the index alone. Built without blocking writes, so it is
-- alone in its migration: CONCURRENTLY cannot run inside a transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "message_template_sends_idx" ON "message"
  ("account_id", "created_at") INCLUDE ("template_id", "device_id", "status")
  WHERE "template_id" IS NOT NULL;
