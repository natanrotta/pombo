import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase, seedDevice } from "@test/database";
import { fakeContentCipher } from "@test/mocks";
import { PrismaConversationsRepository } from "./prisma-conversations.repository";

describe.skipIf(noTestDatabase)(
  "PrismaConversationsRepository (Postgres)",
  () => {
    const cipher = fakeContentCipher();
    const sut = new PrismaConversationsRepository(cipher);
    let device: Awaited<ReturnType<typeof seedDevice>>;
    let other: Awaited<ReturnType<typeof seedDevice>>;

    const add = (
      deviceId: string,
      chatJid: string,
      text: string,
      minute: number,
      id: string = randomUUID(),
    ) =>
      prisma.message.create({
        data: {
          id,
          device_id: deviceId,
          chat_jid: chatJid,
          wa_message_id: randomUUID(),
          sender_jid: chatJid,
          from_me: false,
          type: "text",
          content_encrypted: cipher.seal(deviceId, JSON.stringify({ text })),
          raw_encrypted: "raw",
          sent_at: new Date(Date.UTC(2026, 0, 1, 12, minute)),
        },
      });

    beforeEach(async () => {
      [device, other] = await Promise.all([seedDevice(), seedDevice()]);
    });
    afterEach(() => Promise.all([device.remove(), other.remove()]));

    it("finds the newest message of each chat asked for, only of this device", async () => {
      const tie = randomUUID().slice(1);
      await add(device.deviceId, "a@lid", "old", 1);
      await add(device.deviceId, "a@lid", "new", 2);
      await add(device.deviceId, "b@lid", "first", 3, `0${tie}`);
      await add(device.deviceId, "b@lid", "second", 3, `1${tie}`);
      await add(device.deviceId, "not asked for", "x", 9);
      await add(other.deviceId, "a@lid", "secret", 9);

      const found = await sut.findLastMessages(device.deviceId, [
        "a@lid",
        "b@lid",
        "empty@lid",
      ]);
      expect(
        Object.fromEntries(
          found.map((message) => [
            message.chatJid,
            message.toJSON().content?.text,
          ]),
        ),
      ).toEqual({ "a@lid": "new", "b@lid": "second" });
      expect(await sut.findLastMessages(device.deviceId, [])).toEqual([]);
    });
  },
);
