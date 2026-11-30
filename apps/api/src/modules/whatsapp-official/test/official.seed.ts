import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import type { OfficialTarget } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type {
  InboundMessage,
  OfficialIdentity,
} from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";

/** An account with one official device, for the specs with a real Postgres. */
export async function seedOfficial(): Promise<
  OfficialTarget & {
    officialAccountId: string;
    wabaId: string;
    phoneNumberId: string;
    remove: () => Promise<unknown>;
  }
> {
  const wabaId = randomUUID();
  const phoneNumberId = randomUUID();
  const account = await prisma.account.create({
    data: {
      name: "official spec",
      official_accounts: {
        create: {
          waba_id: wabaId,
          token_encrypted: "sealed",
          token_checked_at: new Date(),
        },
      },
    },
    include: { official_accounts: true },
  });
  const officialAccountId = account.official_accounts[0]!.id;
  const device = await prisma.device.create({
    data: {
      account_id: account.id,
      type: "WHATSAPP_OFFICIAL",
      name: randomUUID(),
      identifier: "5511",
      webhook_settings: { create: { signing_secret: "secret" } },
    },
  });
  await prisma.device_whatsapp_official.create({
    data: {
      device_id: device.id,
      account_id: account.id,
      official_account_id: officialAccountId,
      phone_number_id: phoneNumberId,
      display_phone_number: "+55 11",
    },
  });
  return {
    accountId: account.id,
    deviceId: device.id,
    officialAccountId,
    wabaId,
    phoneNumberId,
    remove: () => prisma.account.delete({ where: { id: account.id } }),
  };
}

export const identity = (
  bsuid: string | null,
  phone: string | null = null,
): OfficialIdentity => ({ bsuid, phone });

export const inbound = (
  from: OfficialIdentity,
  overrides: Partial<InboundMessage> = {},
): InboundMessage => ({
  from,
  waMessageId: `wamid.${randomUUID()}`,
  type: "text",
  content: { text: "oi" },
  raw: { type: "text" },
  media: null,
  replyToWaMessageId: null,
  isForwarded: false,
  occurredAt: new Date("2026-01-01T12:00:00.000Z"),
  error: null,
  opensWindow: true,
  ...overrides,
});
