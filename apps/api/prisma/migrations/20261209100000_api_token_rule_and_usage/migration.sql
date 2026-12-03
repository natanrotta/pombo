-- Who a token may send to (P9), and the hourly count of the requests of each
-- account's tokens to /api/v1 and /api/mcp.

-- CreateEnum
CREATE TYPE "api_token_recipient_rule" AS ENUM ('anyone', 'known');

-- AlterTable
ALTER TABLE "api_token" ADD COLUMN     "recipient_rule" "api_token_recipient_rule" NOT NULL DEFAULT 'anyone';

-- CreateTable
CREATE TABLE "api_request_count" (
    "account_id" TEXT NOT NULL,
    "hour" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "api_request_count_pkey" PRIMARY KEY ("account_id","hour")
);

-- AddForeignKey
ALTER TABLE "api_request_count" ADD CONSTRAINT "api_request_count_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
