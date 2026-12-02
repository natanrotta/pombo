import { randomUUID } from "node:crypto";
import { metaErrorReason, metaErrorRule } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import type { chat as PrismaChat, Prisma } from "@generated/prisma/client";
import {
  noTestDatabase,
  seedDevice,
  type SeededDevice,
  seedOfficialDevice,
} from "@test/database";
import { PrismaConversationsRepository } from "./prisma-conversations.repository";

type MessageData = Partial<Prisma.messageUncheckedCreateInput>;

describe.skipIf(noTestDatabase)(
  "PrismaConversationsRepository (Postgres)",
  () => {
    const sut = new PrismaConversationsRepository();
    let device: SeededDevice;
    let other: SeededDevice;

    const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute));
    const contentOf = (text: string) => JSON.stringify({ text });

    const messageOf = (
      chat: PrismaChat,
      text: string,
      minute: number,
      data: MessageData = {},
    ): Prisma.messageUncheckedCreateInput => ({
      account_id: chat.account_id,
      device_id: chat.device_id,
      chat_id: chat.id,
      type: "INBOUND",
      content_type: "text",
      content: contentOf(text),
      raw: "raw",
      wa_message_id: randomUUID(),
      sender_jid: chat.jid,
      occurred_at: at(minute),
      ...data,
    });
    const add = (
      chat: PrismaChat,
      text: string,
      minute: number,
      data?: MessageData,
    ) => prisma.message.create({ data: messageOf(chat, text, minute, data) });

    const addChat = (
      { accountId, deviceId }: SeededDevice,
      jid: string,
      minute = 0,
    ) =>
      prisma.chat.create({
        data: {
          account_id: accountId,
          device_id: deviceId,
          jid,
          last_message_at: at(minute),
        },
      });
    const chatRow = ({ id }: { id: string }) =>
      prisma.chat.findUniqueOrThrow({ where: { id } });
    const unread = async (chat: { id: string }) =>
      (await chatRow(chat)).unread_count;

    beforeEach(async () => {
      [device, other] = await Promise.all([seedDevice(), seedDevice()]);
    });
    afterEach(() => Promise.all([device.remove(), other.remove()]));

    const previews = async (deviceIds: string[], search?: string) =>
      (await sut.listChatPreviews(deviceIds, { search, limit: 50 })).map(
        (preview) => preview.toJSON(),
      );
    const lastText = async () =>
      (await previews([device.deviceId]))[0]?.lastMessage?.content?.text;

    it("lists only the devices asked for, newest first, each with its message", async () => {
      const third = await seedDevice();
      await add(await addChat(device, "a@lid", 1), "mine", 1);
      await add(await addChat(other, "a@lid", 2), "theirs", 2);
      await add(await addChat(third, "a@lid", 3), "secret", 3);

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

    it("finds a chat only with its own device", async () => {
      const chat = await addChat(device, "a@lid");
      expect((await sut.findChatById(device.deviceId, chat.id))?.jid).toBe(
        "a@lid",
      );
      expect((await sut.findChat(device.deviceId, "a@lid"))?.id).toBe(chat.id);
      expect(await sut.findChatById(other.deviceId, chat.id)).toBeNull();
      expect(await sut.findChat(other.deviceId, "a@lid")).toBeNull();
      expect(await sut.findChatsById(other.deviceId, [chat.id])).toEqual([]);

      const { id } = await add(chat, "oi", 1);
      expect((await sut.findMessage(device.deviceId, id))?.chatId).toBe(
        chat.id,
      );
      expect(await sut.findMessage(other.deviceId, id)).toBeNull();
    });

    it("reads an official chat, which has no jid", async () => {
      const official = await seedOfficialDevice();
      const closes = at(30);
      const chat = await prisma.chat.create({
        data: {
          account_id: official.accountId,
          device_id: official.deviceId,
          type: "WHATSAPP_OFFICIAL",
          phone: "5511999990000",
          close_window_at: closes,
        },
      });
      const { id } = await add(chat, "oi", 1);

      expect(
        (await sut.findChatById(official.deviceId, chat.id))?.toJSON(),
      ).toMatchObject({
        type: "WHATSAPP_OFFICIAL",
        jid: null,
        windowClosesAt: closes.toISOString(),
        unreadCount: 1,
      });
      expect(
        (await sut.findMessage(official.deviceId, id))?.toJSON(),
      ).toMatchObject({ chatId: chat.id, chatJid: null });
      await official.remove();
    });

    describe("the copy of the newest message", () => {
      it("has what the list shows, with the content in clear", async () => {
        const chat = await addChat(device, "a@lid");
        expect((await chatRow(chat)).last_message).toBeNull();

        const received = await add(chat, "oi", 1, {
          sender_name: "Ana",
          occurred_at: new Date("2026-01-01T12:00:00.070Z"),
        });
        expect((await chatRow(chat)).last_message).toEqual({
          id: received.id,
          type: "INBOUND",
          contentType: "text",
          senderName: "Ana",
          status: null,
          content: contentOf("oi"),
          occurredAt: "2026-01-01T12:00:00.070Z",
          errorCode: null,
          errorReason: null,
          deletedScope: null,
        });

        const sent = await add(chat, "olá", 1, {
          type: "OUTBOUND",
          status: "SERVER_ACK",
          source: "dashboard",
        });
        await prisma.message.update({
          where: { id: sent.id },
          data: {
            status: "FAILED",
            error_code: 131047,
            error_reason: "window_closed",
            content: contentOf("editada"),
          },
        });
        expect((await chatRow(chat)).last_message).toEqual({
          id: sent.id,
          type: "OUTBOUND",
          contentType: "text",
          senderName: null,
          status: "FAILED",
          content: contentOf("editada"),
          occurredAt: at(1).toISOString(),
          errorCode: 131047,
          errorReason: "window_closed",
          deletedScope: null,
        });
        expect((await previews([device.deviceId]))[0]?.lastMessage).toEqual({
          id: sent.id,
          senderName: null,
          fromMe: true,
          status: "FAILED",
          type: "text",
          content: { text: "editada" },
          sentAt: at(1).toISOString(),
          errorReason: "window_closed",
          deletedScope: null,
        });

        // One that the conversion could not open never breaks the list.
        await prisma.message.update({
          where: { id: sent.id },
          data: { content: "v1.not-converted" },
        });
        expect(
          (await previews([device.deviceId]))[0]?.lastMessage?.content,
        ).toBeNull();
      });

      it("is the newest, whatever the order they are saved in", async () => {
        const chat = await addChat(device, "a@lid");
        expect(await lastText()).toBeUndefined();

        const tie = randomUUID().slice(1);
        await add(chat, "second", 5, { id: `1${tie}` });
        await add(chat, "first", 5, { id: `0${tie}` });
        const late = await add(chat, "late", 1);
        expect(await lastText()).toBe("second");
        // A change in an older one does not bring it to the front.
        await prisma.message.update({
          where: { id: late.id },
          data: { read_at: at(9) },
        });
        expect(await lastText()).toBe("second");

        const [listed] = await sut.listMessages(device.deviceId, {
          chatId: chat.id,
          limit: 1,
        });
        expect(listed?.toJSON().content?.text).toBe("second");
      });

      it("follows a message to another chat", async () => {
        const [from, to] = [
          await addChat(device, "a@lid", 1),
          await addChat(device, "b@lid", 2),
        ];
        const older = await add(from, "older", 1);
        const moved = await add(from, "moved", 2);
        await prisma.message.update({
          where: { id: moved.id },
          data: { chat_id: to.id },
        });
        expect((await chatRow(from)).last_message).toMatchObject({
          id: older.id,
        });
        expect((await chatRow(to)).last_message).toMatchObject({
          id: moved.id,
        });
        expect([await unread(from), await unread(to)]).toEqual([1, 1]);
      });
    });

    it("counts what was received and not read", async () => {
      const chat = await addChat(device, "a@lid");
      const first = await add(chat, "one", 1);
      const second = await add(chat, "two", 2);
      // None of these is something to read.
      await add(chat, "ours", 3, { type: "OUTBOUND", status: "READ" });
      await add(chat, "👍", 4, { content_type: "reaction" });
      await add(chat, "number changed", 5, { content_type: "system" });
      await add(chat, "read on the phone", 6, { read_at: at(6) });
      expect(await unread(chat)).toBe(2);
      expect(
        (await sut.findChatById(device.deviceId, chat.id))?.toJSON()
          .unreadCount,
      ).toBe(2);

      const read = (id: string) =>
        prisma.message.update({ where: { id }, data: { read_at: at(9) } });
      await read(first.id);
      await read(first.id);
      expect(await unread(chat)).toBe(1);

      await prisma.message.delete({ where: { id: first.id } });
      expect(await unread(chat)).toBe(1);
      await prisma.message.delete({ where: { id: second.id } });
      expect(await unread(chat)).toBe(0);
    });

    it("counts every message when several arrive at once", async () => {
      const chat = await addChat(device, "a@lid");
      await Promise.all(
        Array.from({ length: 12 }, (_, minute) => add(chat, "oi", minute)),
      );
      expect(await unread(chat)).toBe(12);
      await prisma.message.updateMany({
        where: { chat_id: chat.id },
        data: { read_at: at(30) },
      });
      expect(await unread(chat)).toBe(0);
    });

    it.each<[string, MessageData, object | null]>([
      ["no error", { status: "READ" }, null],
      [
        "our reason, with what to do about it",
        {
          status: "FAILED",
          error_code: 131047,
          error_reason: "window_closed",
          error_details: "More than 24 hours",
        },
        {
          reason: "window_closed",
          code: 131047,
          details: "More than 24 hours",
          action: metaErrorRule("window_closed").action,
        },
      ],
      [
        "a reason of ours that Meta does not have",
        { status: "FAILED", error_reason: "expired" },
        { reason: "expired", code: null, details: null, action: null },
      ],
      [
        "only Meta's code",
        { status: "FAILED", error_code: 131026 },
        {
          reason: metaErrorReason(131026),
          code: 131026,
          details: null,
          action: metaErrorRule(metaErrorReason(131026)).action ?? null,
        },
      ],
      [
        "a reason that was renamed since",
        { status: "FAILED", error_code: 131047, error_reason: "old_name" },
        {
          reason: "window_closed",
          code: 131047,
          details: null,
          action: metaErrorRule("window_closed").action,
        },
      ],
      [
        "a code nobody knows",
        { status: "FAILED", error_code: 987654 },
        {
          reason: "unknown_error",
          code: 987654,
          details: null,
          action: metaErrorRule("unknown_error").action ?? null,
        },
      ],
    ])("reads %s", async (_case, data, error) => {
      const chat = await addChat(device, "a@lid");
      const { id } = await add(chat, "oi", 1, { type: "OUTBOUND", ...data });
      expect(
        (await sut.findMessage(device.deviceId, id))?.toJSON().error,
      ).toEqual(error);
    });

    it("the database refuses a state that a message cannot have", async () => {
      const chat = await addChat(device, "a@lid");
      for (const data of [
        { status: "READ" },
        { source: "api" },
        { sent_by_user_id: "user-1" },
        { wa_message_id: null },
        { type: "OUTBOUND", status: "HELD" },
        { type: "OUTBOUND", status: "READ", error_code: 1 },
        { template_id: "template-1" },
      ] as MessageData[]) {
        await expect(add(chat, "oi", 1, data)).rejects.toThrow();
      }
      expect(await prisma.message.count({ where: { chat_id: chat.id } })).toBe(
        0,
      );
    });

    describe("purge", () => {
      // Only what this spec made is that old, so nobody else's row is deleted.
      const expired = { created_at: new Date(Date.UTC(2000, 0, 1)) };
      const cutoff = new Date(Date.UTC(2000, 0, 2));

      it("goes back to the newest one left", async () => {
        const chat = await addChat(device, "a@lid");
        const old = await add(chat, "kept", 1);
        const gone = await add(chat, "gone", 2);
        const expire = (id: string) =>
          prisma.message.update({ where: { id }, data: expired });

        await expire(gone.id);
        await sut.purgeMessages(cutoff);
        expect(await lastText()).toBe("kept");
        expect(await unread(chat)).toBe(1);

        await expire(old.id);
        await sut.purgeMessages(cutoff);
        const row = await chatRow(chat);
        expect(row.last_message).toBeNull();
        expect(row.unread_count).toBe(0);
        expect(row.last_message_at).toEqual(at(0));
      });

      it("never waits for a chat or a message in use", async () => {
        for (const jid of ["busy@lid", "free@lid"]) {
          const chat = await addChat(device, jid);
          await add(chat, "older", 1, expired);
          await add(chat, "newest", 2, expired);
        }
        const left = async () =>
          (
            await prisma.message.findMany({
              where: { device_id: device.deviceId },
              include: { chat: { select: { jid: true } } },
              orderBy: { occurred_at: "asc" },
            })
          ).map(({ chat, occurred_at }) => [
            chat.jid,
            occurred_at.getUTCMinutes(),
          ]);
        const busy = [
          ["busy@lid", 1],
          ["busy@lid", 2],
        ];

        // As the connector does while it saves. If the purge waited, this would
        // end by a timeout.
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`
            SELECT 1 FROM chat
            WHERE device_id = ${device.deviceId} AND jid = 'busy@lid'
            FOR UPDATE`;
          await sut.purgeMessages(cutoff);
        });
        expect(await left()).toEqual(busy);

        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`
            SELECT 1 FROM message
            WHERE device_id = ${device.deviceId} FOR UPDATE`;
          await sut.purgeMessages(cutoff);
        });
        expect(await left()).toEqual(busy);

        await sut.purgeMessages(cutoff);
        expect(await left()).toEqual([]);
        expect(
          (await previews([device.deviceId])).map((chat) => chat.lastMessage),
        ).toEqual([null, null]);
      });

      it("takes everything in batches, but never from a chat in use", async () => {
        const free = [
          await addChat(device, "1@lid"),
          await addChat(device, "2@lid"),
        ];
        const busy = await addChat(device, "busy@lid");
        const kept = await add(free[0]!, "kept", 59);
        await prisma.message.createMany({
          data: [
            ...Array.from({ length: 5000 }, (_, index) =>
              messageOf(free[index % 2]!, "old", index % 59, expired),
            ),
            // Half of them older than the others, and so in every batch.
            ...Array.from({ length: 20 }, (_, index) =>
              messageOf(busy, "busy", 1, {
                created_at: new Date(
                  expired.created_at.getTime() + (index % 2 ? 1000 : -1000),
                ),
              }),
            ),
          ],
        });
        expect(await unread(free[1]!)).toBe(2500);
        const count = (chat: PrismaChat) =>
          prisma.message.count({ where: { chat_id: chat.id } });

        await prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`
              SELECT 1 FROM chat WHERE id = ${busy.id} FOR UPDATE`;
            expect(await sut.purgeMessages(cutoff)).toBe(5000);
            expect(await count(busy)).toBe(20);
          },
          { timeout: 30_000 },
        );
        expect(await Promise.all(free.map(count))).toEqual([1, 0]);
        expect(await Promise.all(free.map(unread))).toEqual([1, 0]);
        expect((await chatRow(free[0]!)).last_message).toMatchObject({
          id: kept.id,
        });
        expect((await chatRow(free[1]!)).last_message).toBeNull();
        expect(await unread(busy)).toBe(20);

        expect(await sut.purgeMessages(cutoff)).toBe(20);
        expect(await count(busy)).toBe(0);
      }, 60_000);
    });

    it("does not stop a device with messages from being deleted", async () => {
      const extra = await seedDevice();
      const chat = await addChat(extra, "a@lid");
      await add(chat, "one", 1);
      await add(chat, "two", 2);
      await extra.remove();
      expect(
        await prisma.chat.count({ where: { device_id: extra.deviceId } }),
      ).toBe(0);
    });

    describe("reactions", () => {
      const react = (
        chat: PrismaChat,
        target: string,
        reactor: string,
        emoji: string,
        minute: number,
        data: Partial<Prisma.message_reactionUncheckedCreateInput> = {},
      ) =>
        prisma.message_reaction.create({
          data: {
            account_id: chat.account_id,
            device_id: chat.device_id,
            chat_id: chat.id,
            target_wa_message_id: target,
            reactor,
            from_me: reactor === "me",
            sender_name: reactor === "me" ? null : reactor,
            emoji,
            occurred_at: at(minute),
            ...data,
          },
        });

      it("come with the message they react to, oldest first, in one page", async () => {
        const chat = await addChat(device, "a@lid");
        const elsewhere = await addChat(device, "b@lid");
        // Before the message is stored: it is found by the provider's id.
        await react(chat, "W1", "ana@lid", "❤️", 3);
        await react(chat, "W1", "me", "👍", 2);
        await react(elsewhere, "W1", "bia@lid", "😂", 4);
        await react(chat, "W2", "ana@lid", "🔥", 5);
        // A removed one is a tombstone: never shown.
        await react(chat, "W2", "bia@lid", "", 6);
        await add(chat, "first", 1, { wa_message_id: "W1" });
        await add(chat, "second", 2, { wa_message_id: "W2" });
        await add(chat, "none", 3);
        await add(elsewhere, "other chat", 1, { wa_message_id: "W1" });

        const page = (
          await sut.listMessages(device.deviceId, {
            chatId: chat.id,
            limit: 10,
          })
        ).map((message) => message.toJSON());
        expect(
          page.map(({ content, reactions }) => [content?.text, reactions]),
        ).toEqual([
          ["none", []],
          [
            "second",
            [
              {
                emoji: "🔥",
                fromMe: false,
                senderName: "ana@lid",
                reactedAt: at(5).toISOString(),
              },
            ],
          ],
          [
            "first",
            [
              {
                emoji: "👍",
                fromMe: true,
                senderName: null,
                reactedAt: at(2).toISOString(),
              },
              {
                emoji: "❤️",
                fromMe: false,
                senderName: "ana@lid",
                reactedAt: at(3).toISOString(),
              },
            ],
          ],
        ]);
        const [other] = await sut.findMessages(device.deviceId, [
          (
            await prisma.message.findFirstOrThrow({
              where: { chat_id: elsewhere.id },
            })
          ).id,
        ]);
        expect(other?.toJSON().reactions.map(({ emoji }) => emoji)).toEqual([
          "😂",
        ]);
      });

      it("go with the purge once they are that old", async () => {
        const chat = await addChat(device, "a@lid");
        const old = new Date(Date.UTC(2000, 0, 1));
        await react(chat, "W1", "ana@lid", "👍", 1, { updated_at: old });
        await react(chat, "W1", "bia@lid", "", 1, { updated_at: old });
        await react(chat, "W1", "me", "❤️", 2);
        await sut.purgeMessages(new Date(Date.UTC(2000, 0, 2)));
        expect(
          await prisma.message_reaction.findMany({
            where: { chat_id: chat.id },
            select: { emoji: true },
          }),
        ).toEqual([{ emoji: "❤️" }]);
      });
    });

    it("pages through a conversation without skipping or repeating", async () => {
      const chat = await addChat(device, "a@lid");
      const tie = randomUUID().slice(1);
      for (const digit of ["0", "1", "2"]) {
        await add(chat, digit, 1, { id: `${digit}${tie}` });
      }
      await add(chat, "oldest", 0);
      await add(await addChat(device, "b@lid"), "another chat", 1);

      const texts: (string | undefined)[] = [];
      let before: { sentAt: Date; id: string } | undefined;
      for (let page = 0; page < 5; page += 1) {
        const [message] = await sut.listMessages(device.deviceId, {
          chatId: chat.id,
          before,
          limit: 1,
        });
        if (!message) break;
        texts.push(message.toJSON().content?.text);
        before = message;
      }
      expect(texts).toEqual(["2", "1", "0", "oldest"]);
      expect(
        await sut.listMessages(device.deviceId, { limit: 50 }),
      ).toHaveLength(5);
    });
  },
);
