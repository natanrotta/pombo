-- CreateEnum
CREATE TYPE "phone_owner" AS ENUM ('USER', 'CONTACT');

-- CreateEnum
CREATE TYPE "contact_name_source" AS ENUM ('CHANNEL', 'USER');

-- CreateEnum
CREATE TYPE "contact_source" AS ENUM ('CHANNEL', 'MANUAL', 'MCP', 'API');

-- CreateEnum
CREATE TYPE "messaging_channel" AS ENUM ('WHATSAPP_WEB', 'WHATSAPP_CLOUD', 'INSTAGRAM');

-- CreateEnum
CREATE TYPE "messaging_identifier_type" AS ENUM ('LID', 'PHONE', 'BSUID', 'IGSID', 'IG_USERNAME');

-- CreateEnum
CREATE TYPE "tag_color" AS ENUM ('blue', 'sky', 'teal', 'green', 'purple', 'pink', 'red', 'gray');

-- CreateTable
CREATE TABLE "phone" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "account_id" TEXT NOT NULL,
    "country_code" TEXT NOT NULL,
    "national_number" TEXT NOT NULL,
    "e164" TEXT NOT NULL,
    "owner_type" "phone_owner" NOT NULL DEFAULT 'CONTACT',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "account_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_source" "contact_name_source" NOT NULL DEFAULT 'USER',
    "email" TEXT,
    "phone_id" TEXT,
    "avatar_key" TEXT,
    "avatar_checked_at" TIMESTAMP(3),
    "source" "contact_source" NOT NULL,
    "merged_into_id" TEXT,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messaging_identity" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "account_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "channel" "messaging_channel" NOT NULL,
    "identifier_type" "messaging_identifier_type" NOT NULL,
    "scope" TEXT NOT NULL DEFAULT '',
    "external_id" TEXT NOT NULL,
    "display_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messaging_identity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tag" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "account_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "color" "tag_color" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact_tag" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "account_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "tag_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_tag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "phone_account_id_owner_type_e164_key" ON "phone"("account_id", "owner_type", "e164");

-- CreateIndex
CREATE UNIQUE INDEX "contact_phone_id_key" ON "contact"("phone_id");

-- CreateIndex
CREATE INDEX "contact_account_id_created_at_id_idx" ON "contact"("account_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "contact_id_account_id_key" ON "contact"("id", "account_id");

-- CreateIndex
CREATE INDEX "messaging_identity_contact_id_idx" ON "messaging_identity"("contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "messaging_identity_account_id_channel_identifier_type_scope_key" ON "messaging_identity"("account_id", "channel", "identifier_type", "scope", "external_id");

-- CreateIndex
CREATE INDEX "tag_account_id_idx" ON "tag"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "tag_id_account_id_key" ON "tag"("id", "account_id");

-- CreateIndex
CREATE INDEX "contact_tag_tag_id_idx" ON "contact_tag"("tag_id");

-- CreateIndex
CREATE UNIQUE INDEX "contact_tag_contact_id_tag_id_key" ON "contact_tag"("contact_id", "tag_id");

-- AddForeignKey
ALTER TABLE "phone" ADD CONSTRAINT "phone_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact" ADD CONSTRAINT "contact_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact" ADD CONSTRAINT "contact_phone_id_fkey" FOREIGN KEY ("phone_id") REFERENCES "phone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messaging_identity" ADD CONSTRAINT "messaging_identity_contact_id_account_id_fkey" FOREIGN KEY ("contact_id", "account_id") REFERENCES "contact"("id", "account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tag" ADD CONSTRAINT "tag_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_tag" ADD CONSTRAINT "contact_tag_contact_id_account_id_fkey" FOREIGN KEY ("contact_id", "account_id") REFERENCES "contact"("id", "account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_tag" ADD CONSTRAINT "contact_tag_tag_id_account_id_fkey" FOREIGN KEY ("tag_id", "account_id") REFERENCES "tag"("id", "account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Written by hand: what Prisma does not model (noted in `schema.prisma`).

-- One live contact per e-mail of an account; a deleted one frees its e-mail.
-- The e-mail is compared as stored: whoever writes it, it is lower case.
ALTER TABLE "contact" ADD CONSTRAINT "contact_email_lower_chk" CHECK ("email" = lower("email"));

CREATE UNIQUE INDEX "contact_email_key" ON "contact"("account_id", "email")
  WHERE "email" IS NOT NULL AND "deleted_at" IS NULL;

-- One tag per label of an account, whatever its case.
CREATE UNIQUE INDEX "tag_label_key" ON "tag"("account_id", lower("label"));

-- What a contact is searched by: its name and its e-mail, folded as the chats
-- are (`search_fold`).
CREATE FUNCTION contact_search_text(name text, email text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path FROM CURRENT
AS $$
  SELECT search_fold(coalesce(name, '') || ' ' || coalesce(email, ''));
$$;

CREATE INDEX "contact_search_idx" ON "contact"
  USING gin ("account_id", contact_search_text("name", "email") gin_trgm_ops);

-- A phone is found by any piece of its digits.
CREATE INDEX "phone_search_idx" ON "phone"
  USING gin ("e164" gin_trgm_ops);
