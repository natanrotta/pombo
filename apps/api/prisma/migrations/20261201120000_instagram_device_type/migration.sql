-- Alone on purpose: Postgres cannot use a new value of an enum in the
-- transaction that creates it, and the next migration uses this one.
ALTER TYPE "device_type" ADD VALUE IF NOT EXISTS 'INSTAGRAM';
