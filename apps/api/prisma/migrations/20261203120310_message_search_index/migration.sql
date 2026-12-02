-- The words of every message, by account (`message_search_text`). Built
-- without blocking writes, so it is alone in its migration: CONCURRENTLY
-- cannot run inside a transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "message_search_idx" ON "message"
  USING gin ("account_id", to_tsvector('simple', message_search_text("content")));
