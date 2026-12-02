-- The nightly `rawPayloads` task reads the messages that still have their
-- payload, oldest first: only those of the last month and the unsettled ones.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "message_raw_created_at_idx" ON "message" ("created_at")
  WHERE "raw" IS NOT NULL;
