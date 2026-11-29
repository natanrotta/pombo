import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";

/** Use it with `describe.skipIf`: these specs need a real Postgres. */
export const noTestDatabase = !process.env["API_TEST_DATABASE_URL"];

/** An account with one device. Deleting the account deletes all of its data. */
export async function seedDevice(): Promise<{
  accountId: string;
  deviceId: string;
  remove: () => Promise<unknown>;
}> {
  const account = await prisma.account.create({ data: { name: "db spec" } });
  const device = await prisma.device.create({
    data: { account_id: account.id, name: randomUUID() },
  });
  return {
    accountId: account.id,
    deviceId: device.id,
    remove: () => prisma.account.delete({ where: { id: account.id } }),
  };
}
