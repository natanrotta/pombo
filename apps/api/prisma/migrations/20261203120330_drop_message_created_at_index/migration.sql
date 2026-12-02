-- It served the message cleanup, which is gone (E03); `message_raw_created_at_idx`
-- serves the payload cleanup.
DROP INDEX CONCURRENTLY IF EXISTS "message_created_at_idx";
