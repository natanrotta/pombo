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

    const addChat = (deviceId: string, jid: string, minute = 0) =>
      prisma.chat.create({
        data: {
          device_id: deviceId,
          jid,
          last_message_at: new Date(Date.UTC(2026, 0, 1, 12, minute)),
        },
      });
    const previews = async (deviceIds: string[], search?: string) =>
      (await sut.listChatPreviews(deviceIds, { search, limit: 50 })).map(
        (preview) => preview.toJSON(),
      );
    const lastText = async () =>
      (await previews([device.deviceId]))[0]?.lastMessage?.content?.text;

    it("lists only the devices asked for, newest first, each with its message", async () => {
      const third = await seedDevice();
      await addChat(device.deviceId, "a@lid", 1);
      await addChat(other.deviceId, "a@lid", 2);
      await addChat(third.deviceId, "a@lid", 3);
      await add(device.deviceId, "a@lid", "mine", 1);
      await add(other.deviceId, "a@lid", "theirs", 2);
      await add(third.deviceId, "a@lid", "secret", 3);

      expect(
        (await previews([device.deviceId, other.deviceId])).map((chat) => [
          chat.deviceId,
          chat.lastMessage?.content?.text,
        ]),
      ).toEqual([
        [other.deviceId, "theirs"],
        [device.deviceId, "mine"],
      ]);
      expect(await previews([])).toEqual([]);
      await third.remove();
    });

    it("keeps the newest message, whatever the order they are saved in", async () => {
      await addChat(device.deviceId, "a@lid");
      expect(await lastText()).toBeUndefined();

      const tie = randomUUID().slice(1);
      await add(device.deviceId, "a@lid", "second", 5, `1${tie}`);
      await add(device.deviceId, "a@lid", "first", 5, `0${tie}`);
      await add(device.deviceId, "a@lid", "late", 1);
      expect(await lastText()).toBe("second");

      const [listed] = await sut.listMessages(device.deviceId, {
        chatJid: "a@lid",
        limit: 1,
      });
      expect(listed?.toJSON().content?.text).toBe("second");
    });

    it("goes back to the newest one left when messages are purged", async () => {
      await addChat(device.deviceId, "a@lid");
      const old = await add(device.deviceId, "a@lid", "kept", 1);
      const gone = await add(device.deviceId, "a@lid", "gone", 2);
      const past = new Date(Date.UTC(2000, 0, 1));
      const expire = (id: string) =>
        prisma.message.update({ where: { id }, data: { created_at: past } });

      // Only what this spec made is that old, so nobody else's row is deleted.
      await expire(gone.id);
      await sut.purgeMessages(new Date(Date.UTC(2000, 0, 2)));
      expect(await lastText()).toBe("kept");

      await expire(old.id);
      await sut.purgeMessages(new Date(Date.UTC(2000, 0, 2)));
      const row = await prisma.chat.findFirstOrThrow({
        where: { device_id: device.deviceId },
      });
      expect(
        Object.entries(row).filter(
          ([column, value]) =>
            column.startsWith("last_message_") &&
            column !== "last_message_at" &&
            value !== null,
        ),
      ).toEqual([]);
    });

    it("purges without ever waiting for a chat or a message in use", async () => {
      const cutoff = new Date(Date.UTC(2000, 0, 2));
      const expired = { created_at: new Date(Date.UTC(2000, 0, 1)) };
      for (const jid of ["busy@lid", "free@lid"]) {
        await addChat(device.deviceId, jid);
        await add(device.deviceId, jid, "older", 1);
        await add(device.deviceId, jid, "newest", 2);
      }
      await prisma.message.updateMany({
        where: { device_id: device.deviceId },
        data: expired,
      });
      const left = async () =>
        (
          await prisma.message.findMany({
            where: { device_id: device.deviceId },
            orderBy: [{ chat_jid: "asc" }, { sent_at: "asc" }],
          })
        ).map(({ chat_jid, sent_at }) => [chat_jid, sent_at.getUTCMinutes()]);

      // As the connector does while it saves. If the purge waited, this would
      // end by a timeout.
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT 1 FROM chat
          WHERE device_id = ${device.deviceId} AND jid = 'busy@lid' FOR UPDATE`;
        await sut.purgeMessages(cutoff);
      });
      expect(await left()).toEqual([["busy@lid", 2]]);

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT 1 FROM message
          WHERE device_id = ${device.deviceId} FOR UPDATE`;
        await sut.purgeMessages(cutoff);
      });
      expect(await left()).toEqual([["busy@lid", 2]]);

      await sut.purgeMessages(cutoff);
      expect(await left()).toEqual([]);
      expect(
        (await previews([device.deviceId])).map((chat) => chat.lastMessage),
      ).toEqual([null, null]);
    });

    it("does not stop a device with messages from being deleted", async () => {
      const extra = await seedDevice();
      await addChat(extra.deviceId, "a@lid");
      await add(extra.deviceId, "a@lid", "one", 1);
      await add(extra.deviceId, "a@lid", "two", 2);
      await extra.remove();
      expect(
        await prisma.chat.count({ where: { device_id: extra.deviceId } }),
      ).toBe(0);
    });

    it("pages through a conversation without skipping or repeating", async () => {
      const tie = randomUUID().slice(1);
      for (const digit of ["0", "1", "2"]) {
        await add(device.deviceId, "a@lid", digit, 1, `${digit}${tie}`);
      }
      await add(device.deviceId, "a@lid", "oldest", 0);

      const texts: (string | undefined)[] = [];
      let before: { sentAt: Date; id: string } | undefined;
      for (let page = 0; page < 4; page += 1) {
        const [message] = await sut.listMessages(device.deviceId, {
          chatJid: "a@lid",
          before,
          limit: 1,
        });
        texts.push(message?.toJSON().content?.text);
        before = message;
      }
      expect(texts).toEqual(["2", "1", "0", "oldest"]);
    });
  },
);
