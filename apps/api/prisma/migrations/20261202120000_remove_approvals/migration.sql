-- The approvals are gone: no send waits for a person any more.
--
-- A message still HELD was never approved by anyone, so it must not leave by
-- itself now. It ends the way a rejection ended (FAILED, reason `rejected`), or
-- as the connector ends a held one past its deadline (`expired`). The agent that
-- sent it learns it from the device's event log, as it learned a rejection
-- (`message.status`, the same as `appendDeviceEvent` writes).
--
-- The `HELD` value stays in the `message_status` enum: Postgres cannot drop an
-- enum value without rebuilding the type and every column that uses it. No code
-- writes or expects it any more (`message-status.spec.ts`).
--
-- The column `device_whatsapp.require_approval` is NOT dropped here: the
-- previous image selects it (Prisma reads every column), and it must keep
-- running during the deploy and after a rollback. Nothing reads it any more;
-- the next release drops it.
--
-- Prisma does not run a migration in one transaction by itself.
BEGIN;

DO $$
DECLARE
  held RECORD;
  next_seq INTEGER;
BEGIN
  FOR held IN
    UPDATE "outbox_message"
    SET "status" = 'FAILED',
        "failure_reason" = CASE WHEN "expires_at" <= now() THEN 'expired' ELSE 'rejected' END,
        "updated_at" = now()
    WHERE "status" = 'HELD'
    RETURNING "device_id", "id", "failure_reason"
  LOOP
    INSERT INTO "device_event_stream" ("device_id", "last_seq") VALUES (held."device_id", 1)
    ON CONFLICT ("device_id") DO UPDATE SET "last_seq" = "device_event_stream"."last_seq" + 1
    RETURNING "last_seq" INTO next_seq;

    INSERT INTO "device_event" ("device_id", "seq", "type", "payload")
    VALUES (
      held."device_id",
      next_seq,
      'message.status',
      jsonb_build_object('outboxId', held."id", 'status', 'FAILED', 'reason', held."failure_reason")
    );

    PERFORM pg_notify('device_events', held."device_id");
  END LOOP;
END $$;

COMMIT;
