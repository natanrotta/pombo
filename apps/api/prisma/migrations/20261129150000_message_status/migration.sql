-- How far each message we sent got. Additive: a connector from before this
-- migration keeps working, and leaves it null.
ALTER TABLE "message" ADD COLUMN "status" "message_status";

-- What Pingo sent already has its status in the queue. For what was typed on
-- the phone before this, nobody knows.
UPDATE "message" m
SET "status" = o."status"
FROM "outbox_message" o
WHERE m."from_me"
  AND o."device_id" = m."device_id"
  AND o."wa_message_id" = m."wa_message_id"
  AND o."status" IN ('SERVER_ACK', 'DELIVERY_ACK', 'READ');

-- Prisma cannot express it: only our messages have one, and only after they left.
ALTER TABLE "message" ADD CONSTRAINT "message_status_chk" CHECK (
  "status" IS NULL
  OR ("from_me" AND "status" IN ('SERVER_ACK', 'DELIVERY_ACK', 'READ'))
);
