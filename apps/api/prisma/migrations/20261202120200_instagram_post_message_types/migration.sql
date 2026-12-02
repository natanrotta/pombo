-- Alone on purpose: Postgres cannot use a new value of an enum in the
-- transaction that creates it, and the next migration uses these.
ALTER TYPE "message_content_type" ADD VALUE IF NOT EXISTS 'comment';
ALTER TYPE "message_content_type" ADD VALUE IF NOT EXISTS 'mention';
ALTER TYPE "message_content_type" ADD VALUE IF NOT EXISTS 'share';
