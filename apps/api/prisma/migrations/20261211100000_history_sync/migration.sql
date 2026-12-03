-- CreateEnum
CREATE TYPE "history_sync_trigger" AS ENUM ('PAIRING', 'MANUAL');

-- CreateEnum
CREATE TYPE "history_sync_status" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED', 'CANCELED');

-- AlterTable
ALTER TABLE "device_whatsapp" ADD COLUMN     "sync_history" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "history_sync" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "device_id" TEXT NOT NULL,
    "trigger" "history_sync_trigger" NOT NULL,
    "status" "history_sync_status" NOT NULL DEFAULT 'QUEUED',
    "total" INTEGER NOT NULL DEFAULT 0,
    "done" INTEGER NOT NULL DEFAULT 0,
    "error_code" TEXT,
    "claimed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "canceled_at" TIMESTAMP(3),

    CONSTRAINT "history_sync_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "history_sync_account_id_idx" ON "history_sync"("account_id");

-- CreateIndex
CREATE INDEX "history_sync_device_id_idx" ON "history_sync"("device_id");

-- AddForeignKey
ALTER TABLE "history_sync" ADD CONSTRAINT "history_sync_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One import at a time per device: a second start finds the running one.
CREATE UNIQUE INDEX "history_sync_active_key" ON "history_sync" ("device_id")
  WHERE "status" IN ('QUEUED', 'RUNNING');

-- For the sweep of the `history-sync` queue (MANUAL only: the connector drives
-- the PAIRING ones).
CREATE INDEX "history_sync_pending_idx" ON "history_sync" ("claimed_at")
  WHERE "status" IN ('QUEUED', 'RUNNING') AND "trigger" = 'MANUAL';

-- The progress goes to the dashboard's live stream as it is committed. Unlike
-- the other live events it carries its numbers: they are no one's data, and the
-- widget follows several imports at once without reading each one again.
CREATE FUNCTION history_sync_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM pg_notify('live_events', json_strip_nulls(json_build_object(
    'a', NEW.account_id, 't', 'history_sync.progress', 'd', NEW.device_id,
    's', json_build_object(
      'id', NEW.id, 'status', NEW.status, 'done', NEW.done, 'total', NEW.total,
      'errorCode', NEW.error_code)
  ))::text);
  RETURN NULL;
END $$;

CREATE TRIGGER history_sync_live_created AFTER INSERT ON history_sync
  FOR EACH ROW EXECUTE FUNCTION history_sync_live();

CREATE TRIGGER history_sync_live_updated
  AFTER UPDATE OF status, done, total ON history_sync
  FOR EACH ROW WHEN (
    OLD.status IS DISTINCT FROM NEW.status
    OR OLD.done IS DISTINCT FROM NEW.done
    OR OLD.total IS DISTINCT FROM NEW.total)
  EXECUTE FUNCTION history_sync_live();

-- An imported history is thousands of rows in a few transactions: one notice
-- per message would flood the stream. The connector sets `pingo.history_import`
-- for those transactions and tells each chat once (`chat.updated`) instead. As
-- in 20261205100000_official_reaction_rows but for the second IF.
CREATE OR REPLACE FUNCTION message_live() RETURNS trigger LANGUAGE plpgsql
SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.content_type = 'reaction' THEN
    RETURN NULL;
  END IF;
  IF current_setting('pingo.history_import', true) = 'on' THEN
    RETURN NULL;
  END IF;
  PERFORM live_event(
    NEW.account_id,
    CASE TG_OP WHEN 'INSERT' THEN 'message.created' ELSE 'message.updated' END,
    NEW.device_id, NEW.chat_id, NEW.id);
  RETURN NULL;
END $$;
