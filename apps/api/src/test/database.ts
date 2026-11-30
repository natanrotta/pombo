import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";

/** Use it with `describe.skipIf`: these specs need a real Postgres. */
export const noTestDatabase = !process.env["API_TEST_DATABASE_URL"];

export interface SeededDevice {
  accountId: string;
  deviceId: string;
  remove: () => Promise<unknown>;
}

export interface SeededOfficialDevice extends SeededDevice {
  officialAccountId: string;
  phoneNumberId: string;
}

/** An account with one device. Deleting the account deletes all of its data. */
export async function seedDevice(): Promise<SeededDevice> {
  const account = await prisma.account.create({ data: { name: "db spec" } });
  const device = await prisma.device.create({
    data: {
      account_id: account.id,
      name: randomUUID(),
      whatsapp: { create: {} },
      webhook_settings: { create: { signing_secret: "secret" } },
    },
  });
  return {
    accountId: account.id,
    deviceId: device.id,
    remove: () => prisma.account.delete({ where: { id: account.id } }),
  };
}

/** The same, with a number of Meta's. */
export async function seedOfficialDevice(): Promise<SeededOfficialDevice> {
  const account = await prisma.account.create({ data: { name: "db spec" } });
  const official = await prisma.whatsapp_official_account.create({
    data: {
      account_id: account.id,
      waba_id: randomUUID(),
      token_encrypted: "sealed",
      token_checked_at: new Date(),
    },
  });
  const phoneNumberId = randomUUID();
  const device = await prisma.device.create({
    data: {
      account_id: account.id,
      type: "WHATSAPP_OFFICIAL",
      name: randomUUID(),
      identifier: "5511999990000",
      official: {
        create: {
          official_account_id: official.id,
          phone_number_id: phoneNumberId,
          display_phone_number: "+55 11 99999-0000",
        },
      },
      webhook_settings: { create: { signing_secret: "secret" } },
    },
  });
  return {
    accountId: account.id,
    deviceId: device.id,
    officialAccountId: official.id,
    phoneNumberId,
    remove: () => prisma.account.delete({ where: { id: account.id } }),
  };
}
