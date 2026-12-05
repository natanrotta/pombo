-- Stage 6 of the simplification: no job queue and no nightly task runner. What
-- the queues carried is now a loop over its own table, an action of the
-- request, or gone with its screen.
--
-- Gone with their features: the connection history (`device_connection_log`)
-- and the API usage chart (`api_request_count`). Gone with the queues: the dead
-- letters and the nightly tasks. The history import and the template import
-- keep their state in memory, and their result in columns.

-- The connection history also fed the reconnect-storm breaker of the connector
-- after a restart: the session keeps its last connections itself.
ALTER TABLE "device_whatsapp" ADD COLUMN     "history_progress" INTEGER,
ADD COLUMN     "history_progress_at" TIMESTAMP(3),
ADD COLUMN     "recent_connections" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[];

-- An import of the templates runs whole, in one process: what it did not see
-- is removed at its end, without a row per import. Each template keeps when
-- the newest import that saw it started, so an older import, saved later,
-- does not remove what a newer one read.
ALTER TABLE "message_template" DROP COLUMN "last_sync_id",
ADD COLUMN     "imported_at" TIMESTAMP(3);

ALTER TABLE "whatsapp_official_account" ADD COLUMN     "templates_saved" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "templates_sync_error" TEXT,
ADD COLUMN     "templates_synced_at" TIMESTAMP(3);

-- Their foreign keys, indexes, CHECKs and triggers go with them.
DROP TABLE "api_request_count";
DROP TABLE "device_connection_log";
DROP TABLE "history_sync";
DROP TABLE "maintenance_task";
DROP TABLE "message_template_sync";
DROP TABLE "queue_dead_letter";

-- The live notice of `history_sync` (20261211100000_history_sync). The
-- connector and the API now send `history_sync.progress` themselves.
DROP FUNCTION "history_sync_live"();

DROP TYPE "dead_letter_status";
DROP TYPE "history_sync_status";
DROP TYPE "history_sync_trigger";
DROP TYPE "template_sync_status";
