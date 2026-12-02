-- E11: an Instagram device reacts (❤) and takes the reaction back. Its queue
-- carries the reaction without a row of "message": a row that sends a message
-- keeps its id ("message_id" = "id", as before, so the joins on the id still
-- hold), and the row of a reaction has no message and keeps what it sends in
-- "reaction". The reaction itself is shown on its target, from
-- "message_reaction", once Meta takes it.
ALTER TABLE "instagram_outbox" DROP CONSTRAINT "instagram_outbox_id_fkey";

ALTER TABLE "instagram_outbox"
  ADD COLUMN "message_id" TEXT,
  ADD COLUMN "reaction" TEXT,
  ADD COLUMN "error_code" INTEGER,
  ADD COLUMN "error_reason" TEXT,
  ADD COLUMN "error_details" TEXT;

CREATE UNIQUE INDEX "instagram_outbox_message_id_key" ON "instagram_outbox"("message_id");

ALTER TABLE "instagram_outbox" ADD CONSTRAINT "instagram_outbox_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A row sends one thing: its message, or a reaction. NULL-safe: a row with
-- neither must fail it, not pass as unknown.
ALTER TABLE "instagram_outbox" ADD CONSTRAINT "instagram_outbox_sends_one" CHECK (
  ("message_id" IS NOT NULL AND "message_id" = "id" AND "reaction" IS NULL)
  OR ("message_id" IS NULL AND "reaction" IS NOT NULL));
