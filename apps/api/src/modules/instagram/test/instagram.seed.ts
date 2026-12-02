import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import type { InstagramTarget } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type { InstagramMessage } from "@modules/instagram/domain/value-object/instagram-webhook";

/** An account with one Instagram device, for the specs with a real Postgres. */
export async function seedInstagram(): Promise<
  InstagramTarget & { remove: () => Promise<unknown> }
> {
  const account = await prisma.account.create({
    data: { name: "instagram spec" },
  });
  const instagramId =
    String(Date.now()) + String(Math.floor(Math.random() * 1e6));
  const device = await prisma.device.create({
    data: {
      account_id: account.id,
      type: "INSTAGRAM",
      name: randomUUID(),
      signing_secret: "secret",
      instagram: {
        create: {
          instagram_id: instagramId,
          username: "cuidda.demo",
          api: "FACEBOOK",
          token_encrypted: "sealed",
          token_changed_at: new Date(),
          status: "ACTIVE",
        },
      },
    },
  });
  return {
    accountId: account.id,
    deviceId: device.id,
    instagramId,
    username: "cuidda.demo",
    remove: () => prisma.account.delete({ where: { id: account.id } }),
  };
}

/** A text of the person, as the webhook reads it. */
export const instagramMessage = (
  overrides: Partial<InstagramMessage> & { text?: string } = {},
): InstagramMessage => {
  const { text = "oi", ...rest } = overrides;
  const mid = rest.mid ?? "m1";
  const occurredAt = rest.occurredAt ?? new Date();
  return {
    mid,
    peer: "998877",
    isEcho: false,
    isDeleted: false,
    replyToMid: null,
    occurredAt,
    raw: {},
    parts: [
      { mid, type: "text", content: { text }, mediaUrl: null, occurredAt },
    ],
    ...rest,
  };
};

export const eventTypes = async (deviceId: string): Promise<string[]> =>
  (
    await prisma.device_event.findMany({
      where: { device_id: deviceId },
      orderBy: { seq: "asc" },
    })
  ).map(({ type, payload }) => {
    const { change, origin } = payload as { change?: string; origin?: string };
    return [type, change ?? origin].filter(Boolean).join(":");
  });
