import { randomUUID } from "node:crypto";
import { metaErrorReason, metaErrorRule } from "@pingo/shared-types";
import {
  mergeChatActivity,
  recordChatActivity,
} from "@core/database/chat-activity";
import { prisma } from "@core/database/prisma/prisma-client";
import { reactionContent } from "@core/database/save-message-reaction";
import type { chat as PrismaChat, Prisma } from "@generated/prisma/client";
import { seedInstagram } from "@modules/instagram/test/instagram.seed";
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
    ) =>
      // As every writer of `message` does: the row, then what it changes in
      // its chat (`recordChatActivity`), in one transaction.
      prisma.$transaction(async (tx) => {
        const message = await tx.message.create({
          data: messageOf(chat, text, minute, data),
        });
        await recordChatActivity(tx, {
          chatId: message.chat_id,
          direction: message.type,
          contentType: message.content_type,
          waMessageId: message.wa_message_id,
          occurredAt: message.occurred_at,
        });
        return message;
      });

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

    const previews = async (
      deviceIds: string[],
      search?: string,
      accountId = device.accountId,
    ) =>
      (
        await sut.listInbox(accountId, {
          deviceIds,
          tab: "all",
          search,
          limit: 50,
        })
      ).chats.map((preview) => preview.toJSON());
    /** Another device of the same account. */
    const addSibling = async ({
      accountId,
    }: SeededDevice): Promise<SeededDevice> => {
      const sibling = await prisma.device.create({
        data: {
          account_id: accountId,
          name: randomUUID(),
          whatsapp: { create: {} },
          signing_secret: "secret",
        },
      });
      return {
        accountId,
        deviceId: sibling.id,
        remove: () => prisma.device.delete({ where: { id: sibling.id } }),
      };
    };
    const lastText = async () =>
      (await previews([device.deviceId]))[0]?.lastMessage?.content?.text;

    it("lists only the devices asked for, newest first, each with its message", async () => {
      const sibling = await addSibling(device);
      const third = await addSibling(device);
      await add(await addChat(device, "a@lid", 1), "mine", 1);
      await add(await addChat(sibling, "a@lid", 2), "theirs", 2);
      await add(await addChat(third, "a@lid", 3), "secret", 3);
      await add(await addChat(other, "a@lid", 4), "another account", 4);

      expect(
        (await previews([device.deviceId, sibling.deviceId])).map((chat) => [
          chat.deviceId,
          chat.lastMessage?.content?.text,
        ]),
      ).toEqual([
        [sibling.deviceId, "theirs"],
        [device.deviceId, "mine"],
      ]);
      expect(await previews([])).toEqual([]);
      // A device of another account, even when asked for, is never read.
      expect(await previews([device.deviceId, other.deviceId])).toHaveLength(1);
    });

    it("finds a chat only with its own device", async () => {
      const chat = await addChat(device, "a@lid");
      const sibling = await addSibling(device);
      expect(
        (await sut.findChatById(device.accountId, device.deviceId, chat.id))
          ?.jid,
      ).toBe("a@lid");
      expect(
        (await sut.findChat(device.accountId, device.deviceId, "a@lid"))?.id,
      ).toBe(chat.id);
      expect(
        await sut.findChatById(device.accountId, sibling.deviceId, chat.id),
      ).toBeNull();
      expect(
        await sut.findChat(device.accountId, sibling.deviceId, "a@lid"),
      ).toBeNull();
      expect(
        await sut.findChatsById(device.accountId, sibling.deviceId, [chat.id]),
      ).toEqual([]);

      const { id } = await add(chat, "oi", 1);
      expect(
        (await sut.findMessage(device.accountId, device.deviceId, id))?.chatId,
      ).toBe(chat.id);
      expect(
        await sut.findMessage(device.accountId, sibling.deviceId, id),
      ).toBeNull();
    });

    it("finds nothing with the id of another account, even with the right device", async () => {
      const chat = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "a@lid",
          phone: "5511999990000",
          last_message_at: at(0),
        },
      });
      const { id } = await add(chat, "oi", 1);
      const [mine, theirs] = [device.accountId, other.accountId];
      const filter = { limit: 50 };

      expect(await sut.findChatById(mine, device.deviceId, chat.id)).not.toBe(
        null,
      );
      expect(
        await sut.listMessages(mine, device.deviceId, filter),
      ).toHaveLength(1);

      expect(await sut.findChat(theirs, device.deviceId, "a@lid")).toBeNull();
      expect(
        await sut.findChatById(theirs, device.deviceId, chat.id),
      ).toBeNull();
      expect(
        await sut.findChatsById(theirs, device.deviceId, [chat.id]),
      ).toEqual([]);
      expect(
        await sut.findChatByPhone(theirs, device.deviceId, "5511999990000"),
      ).toBeNull();
      expect(await sut.listChats(theirs, device.deviceId, filter)).toEqual([]);
      expect(
        await sut.listInbox(theirs, {
          deviceIds: [device.deviceId],
          tab: "all",
          limit: 50,
        }),
      ).toEqual({ chats: [], next: null });
      expect(await sut.findChatPreviews(theirs, [chat.id])).toEqual([]);
      expect(await sut.countUnreadChats(theirs)).toBe(0);
      expect(
        await sut.searchMessages(theirs, { query: "oi:*", limit: 50 }),
      ).toEqual([]);
      expect(await sut.findMessage(theirs, device.deviceId, id)).toBeNull();
      expect(await sut.findMessages(theirs, device.deviceId, [id])).toEqual([]);
      expect(await sut.listMessages(theirs, device.deviceId, filter)).toEqual(
        [],
      );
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
        (
          await sut.findChatById(official.accountId, official.deviceId, chat.id)
        )?.toJSON(),
      ).toMatchObject({
        type: "WHATSAPP_OFFICIAL",
        jid: null,
        windowClosesAt: closes.toISOString(),
        unreadCount: 1,
      });
      expect(
        (
          await sut.findMessage(official.accountId, official.deviceId, id)
        )?.toJSON(),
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

        const [listed] = await sut.listMessages(
          device.accountId,
          device.deviceId,
          {
            chatId: chat.id,
            limit: 1,
          },
        );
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
        (
          await sut.findChatById(device.accountId, device.deviceId, chat.id)
        )?.toJSON().unreadCount,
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

    it("reads every unread message of a chat, past any cap, and only its own", async () => {
      const chat = await addChat(device, "1@lid");
      const mine = await addChat(device, "2@lid");
      for (let minute = 0; minute < 120; minute += 1) {
        await add(chat, `m${minute}`, minute % 60);
      }
      await add(chat, "ours", 1, { type: "OUTBOUND" });
      await add(mine, "other chat", 1);
      expect(await unread(chat)).toBe(120);

      const now = new Date();
      expect(
        await sut.markChatRead(device.accountId, device.deviceId, chat.id, now),
      ).toBe(120);
      expect(await unread(chat)).toBe(0);
      expect(await unread(mine)).toBe(1);
      // Another account reads nothing, even with the right device and chat.
      expect(
        await sut.markChatRead(other.accountId, device.deviceId, mine.id, now),
      ).toBe(0);
      expect(await unread(mine)).toBe(1);
      expect(
        await sut.markChatRead(device.accountId, device.deviceId, chat.id, now),
      ).toBe(0);
    });

    it("tells what one mark owes a receipt, the newest first, and nothing read by another path", async () => {
      const chat = await addChat(device, "1@g.us");
      const before = new Date("2026-01-01T00:00:00Z");
      const mark = new Date("2026-01-02T00:00:00Z");
      // Read later by another path (a deletion, another mark): not this job's.
      await add(chat, "read after", 5, {
        wa_message_id: "LATER",
        read_at: new Date("2026-01-03T00:00:00Z"),
      });
      await add(chat, "read before", 1, {
        wa_message_id: "old",
        read_at: before,
      });
      await add(chat, "a", 2, {
        wa_message_id: "A",
        sender_jid: "9@lid",
        read_at: mark,
      });
      await add(chat, "b", 3, {
        wa_message_id: "B",
        sender_jid: "8@lid",
        read_at: mark,
      });
      await add(chat, "ours", 4, { type: "OUTBOUND", read_at: mark });

      expect(await sut.readReceiptTargetInternal(chat.id, mark, 300)).toEqual({
        accountId: device.accountId,
        deviceId: device.deviceId,
        deviceType: "WHATSAPP",
        chatId: chat.id,
        jid: "1@g.us",
        igsid: null,
        windowClosesAt: null,
        messages: [
          { waMessageId: "B", senderJid: "8@lid" },
          { waMessageId: "A", senderJid: "9@lid" },
        ],
      });
      expect(
        await sut.readReceiptTargetInternal(chat.id, new Date(), 300),
      ).toBeNull();
      expect(
        await sut.readReceiptTargetInternal("missing", mark, 300),
      ).toBeNull();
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
        (await sut.findMessage(device.accountId, device.deviceId, id))?.toJSON()
          .error,
      ).toEqual(error);
    });

    it("the database refuses a state that a message cannot have", async () => {
      const chat = await addChat(device, "a@lid");
      for (const data of [
        { status: "READ" },
        { source: "api" },
        { sent_by_user_id: "user-1" },
        { wa_message_id: null },
        { type: "OUTBOUND", status: "READ", error_code: 1 },
        { template_id: "template-1" },
      ] as MessageData[]) {
        await expect(add(chat, "oi", 1, data)).rejects.toThrow();
      }
      expect(await prisma.message.count({ where: { chat_id: chat.id } })).toBe(
        0,
      );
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
      /** A reaction as every channel stores it: a row of `message` that
       *  names its target by the provider's id. From `me` it is one we sent. */
      const react = (
        chat: PrismaChat,
        target: string,
        reactor: string,
        emoji: string,
        minute: number,
        data: MessageData = {},
      ) =>
        add(chat, "", minute, {
          type: reactor === "me" ? "OUTBOUND" : "INBOUND",
          status: reactor === "me" ? "SERVER_ACK" : null,
          content_type: "reaction",
          content: reactionContent(emoji),
          raw: null,
          target_wa_message_id: target,
          sender_jid: reactor === "me" ? null : reactor,
          sender_name: reactor === "me" ? null : reactor,
          ...data,
        });

      it("the row of a reaction is never shown as a message: only on its target", async () => {
        const chat = await addChat(device, "a@lid");
        const target = await add(chat, "oi", 1, { wa_message_id: "W1" });
        const carrier = await react(chat, "W1", "me", "👍", 2);
        const read = (id: string) =>
          sut.findMessage(device.accountId, device.deviceId, id);

        const page = await sut.listMessages(device.accountId, device.deviceId, {
          chatId: chat.id,
          limit: 10,
        });
        expect(page.map(({ id }) => id)).toEqual([target.id]);
        expect(page[0]?.toJSON().reactions).toMatchObject([
          { emoji: "👍", fromMe: true },
        ]);
        expect(await read(carrier.id)).toBeNull();
        expect(await read(target.id)).not.toBeNull();
        // Nor in the chat's line, nor as an answer.
        expect(await chatRow(chat)).toMatchObject({
          last_message: { id: target.id },
          waiting_since: at(1),
        });
      });

      it.each(["PENDING", "SENDING", "FAILED", "UNCERTAIN"] as const)(
        "one of ours that is %s is not shown: the channel did not take it",
        async (status) => {
          const chat = await addChat(device, "a@lid");
          await add(chat, "oi", 1, { wa_message_id: "W1" });
          await react(chat, "W1", "me", "👍", 2);
          await react(chat, "W1", "me", "🔥", 3, {
            status,
            error_reason: status === "FAILED" ? "x" : null,
          });
          const [message] = await sut.listMessages(
            device.accountId,
            device.deviceId,
            { chatId: chat.id, limit: 10 },
          );
          expect(message?.toJSON().reactions.map(({ emoji }) => emoji)).toEqual(
            ["👍"],
          );
        },
      );

      it("in a chat of one person, each side has one: the newest, and none once removed", async () => {
        const chat = await addChat(device, "a@lid");
        await add(chat, "first", 1, { wa_message_id: "W1" });
        await add(chat, "second", 2, { wa_message_id: "W2" });
        await react(chat, "W1", "a@lid", "❤️", 3);
        await react(chat, "W1", "a@lid", "🔥", 4);
        await react(chat, "W1", "me", "👍", 5);
        await react(chat, "W2", "a@lid", "😂", 6);
        await react(chat, "W2", "a@lid", "", 7);

        const page = await sut.listMessages(device.accountId, device.deviceId, {
          chatId: chat.id,
          limit: 10,
        });
        expect(
          page.map((message) => [
            message.toJSON().content?.text,
            message.toJSON().reactions.map(({ emoji }) => emoji),
          ]),
        ).toEqual([
          ["second", []],
          ["first", ["🔥", "👍"]],
        ]);
      });

      it("two that happened in the same second: the last to arrive is the one shown", async () => {
        const chat = await addChat(device, "a@lid");
        await add(chat, "oi", 1, { wa_message_id: "W1" });
        await react(chat, "W1", "a@lid", "❤️", 3);
        await react(chat, "W1", "a@lid", "🔥", 3);
        const [message] = await sut.listMessages(
          device.accountId,
          device.deviceId,
          { chatId: chat.id, limit: 10 },
        );
        expect(message?.toJSON().reactions.map(({ emoji }) => emoji)).toEqual([
          "🔥",
        ]);
      });

      const addCarrier = (chat: PrismaChat, minute: number, text = "") =>
        add(chat, text, minute, {
          type: "OUTBOUND",
          status: "SERVER_ACK",
          content_type: "reaction",
          ...(text === "" && { content: "{}" }),
        });

      it("a carrier changing its status leaves the chat's line as it was", async () => {
        const chat = await addChat(device, "a@lid");
        const target = await add(chat, "oi", 1);
        const carrier = await addCarrier(chat, 2);
        const before = (await chatRow(chat)).last_message;
        expect(before).toMatchObject({ id: target.id });

        for (const status of ["DELIVERY_ACK", "READ", "FAILED"] as const) {
          await prisma.message.update({
            where: { id: carrier.id },
            data: { status, error_reason: status === "FAILED" ? "x" : null },
          });
        }

        expect((await chatRow(chat)).last_message).toEqual(before);
      });

      it.each([
        ["goes to another chat", "move"],
        ["is deleted", "delete"],
      ] as const)(
        "when the newest %s, a carrier never takes its place",
        async (_name, how) => {
          const [chat, elsewhere] = [
            await addChat(device, "a@lid", 1),
            await addChat(device, "b@lid", 1),
          ];
          const older = await add(chat, "older", 1);
          await addCarrier(chat, 2);
          const newest = await add(chat, "newest", 3);
          expect((await chatRow(chat)).last_message).toMatchObject({
            id: newest.id,
          });

          if (how === "move") {
            await prisma.message.update({
              where: { id: newest.id },
              data: { chat_id: elsewhere.id },
            });
          } else {
            await prisma.message.delete({ where: { id: newest.id } });
          }

          expect((await chatRow(chat)).last_message).toMatchObject({
            id: older.id,
          });
        },
      );

      it("a chat with only a carrier left has no line", async () => {
        const chat = await addChat(device, "a@lid", 1);
        await addCarrier(chat, 1);
        const only = await add(chat, "only", 2);
        await prisma.message.delete({ where: { id: only.id } });
        expect((await chatRow(chat)).last_message).toBeNull();
      });

      it("a search never finds a carrier, whatever it holds", async () => {
        const chat = await addChat(device, "a@lid", 1);
        const shown = await add(chat, "orçamento", 1);
        await addCarrier(chat, 2, "orçamento");
        const found = await sut.searchMessages(device.accountId, {
          query: "orcamento:*",
          limit: 50,
        });
        expect(found.map(({ id }) => id)).toEqual([shown.id]);
      });

      it("a carrier cannot be deleted for me: it would show as a message", async () => {
        const chat = await addChat(device, "a@lid", 1);
        const carrier = await addCarrier(chat, 1);
        expect(
          await sut.deleteForMe(
            device.accountId,
            device.deviceId,
            carrier.id,
            at(5),
          ),
        ).toBe("missing");
        expect(
          await prisma.message.findUniqueOrThrow({ where: { id: carrier.id } }),
        ).toMatchObject({ content_type: "reaction", deleted_at: null });
      });

      it.each(["reaction", "revoke"] as const)(
        "a %s of ours, queued or sent, is in no list, no line and no count",
        async (contentType) => {
          const chat = await addChat(device, "a@lid", 1);
          const target = await add(chat, "oi", 1);
          const carriers = [];
          for (const status of ["PENDING", "SERVER_ACK", "FAILED"] as const) {
            carriers.push(
              await add(chat, "", 2, {
                type: "OUTBOUND",
                status,
                source: "api",
                content_type: contentType,
                content: "{}",
                raw: null,
                outgoing: "{}",
                wa_message_id: null,
                sender_jid: null,
                idempotency_key: randomUUID(),
                request_hash: "h",
              }),
            );
          }

          const page = await sut.listMessages(
            device.accountId,
            device.deviceId,
            { chatId: chat.id, limit: 10 },
          );
          expect(page.map(({ id }) => id)).toEqual([target.id]);
          for (const { id } of carriers) {
            expect(
              await sut.findMessage(device.accountId, device.deviceId, id),
            ).toBeNull();
          }
          // The chat's line, its place, its count and its wait stay the
          // target's.
          expect(await chatRow(chat)).toMatchObject({
            last_message: { id: target.id },
            last_message_at: at(1),
            unread_count: 1,
            waiting_since: at(1),
          });
          expect(await previews([device.deviceId])).toMatchObject([
            { id: chat.id, unreadCount: 1, lastMessage: { id: target.id } },
          ]);
          expect(
            await sut.searchMessages(device.accountId, {
              query: "oi:*",
              limit: 50,
            }),
          ).toMatchObject([{ id: target.id }]);
        },
      );

      it("come with the message they react to, oldest first, in one page", async () => {
        // A group: each member has their own.
        const chat = await prisma.chat.create({
          data: {
            account_id: device.accountId,
            device_id: device.deviceId,
            jid: "1-2@g.us",
            is_group: true,
            last_message_at: at(0),
          },
        });
        const elsewhere = await addChat(device, "b@lid");
        // Before the message is stored: it is found by the provider's id.
        await react(chat, "W1", "ana@lid", "❤️", 3);
        await react(chat, "W1", "me", "👍", 2);
        await react(elsewhere, "W1", "b@lid", "😂", 4);
        await react(chat, "W2", "ana@lid", "🔥", 5);
        // One without an emoji removed it: never shown.
        await react(chat, "W2", "bia@lid", "👍", 5);
        await react(chat, "W2", "bia@lid", "", 6);
        await add(chat, "first", 1, { wa_message_id: "W1" });
        await add(chat, "second", 2, { wa_message_id: "W2" });
        await add(chat, "none", 3);
        await add(elsewhere, "other chat", 1, { wa_message_id: "W1" });

        const page = (
          await sut.listMessages(device.accountId, device.deviceId, {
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
        const [other] = await sut.findMessages(
          device.accountId,
          device.deviceId,
          [
            (
              await prisma.message.findFirstOrThrow({
                where: { chat_id: elsewhere.id, content_type: "text" },
              })
            ).id,
          ],
        );
        expect(other?.toJSON().reactions.map(({ emoji }) => emoji)).toEqual([
          "😂",
        ]);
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
        const [message] = await sut.listMessages(
          device.accountId,
          device.deviceId,
          {
            chatId: chat.id,
            before,
            limit: 1,
          },
        );
        if (!message) break;
        texts.push(message.toJSON().content?.text);
        before = message;
      }
      expect(texts).toEqual(["2", "1", "0", "oldest"]);
      expect(
        await sut.listMessages(device.accountId, device.deviceId, {
          limit: 50,
        }),
      ).toHaveLength(5);
    });

    it("the inbox has a tab for each state, and goes page by page", async () => {
      const unread = await addChat(device, "unread@lid", 5);
      await add(unread, "oi", 5);
      const answered = await addChat(device, "answered@lid", 4);
      await add(answered, "oi", 3, { read_at: at(3) });
      await add(answered, "olá, já respondo", 4, { type: "OUTBOUND" });
      const group = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "1@g.us",
          is_group: true,
          last_message_at: at(2),
        },
      });
      await add(group, "bom dia", 2, { read_at: at(2) });
      const comments = await addChat(device, "fan@lid", 1);
      await add(comments, "lindo!", 1, {
        wa_message_id: `comment:${randomUUID()}`,
        content_type: "comment",
      });
      // No activity at all: not in the inbox.
      await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "silent@lid",
        },
      });

      const tab = async (name: "all" | "unread" | "waiting" | "groups") =>
        (
          await sut.listInbox(device.accountId, { tab: name, limit: 50 })
        ).chats.map((preview) => preview.toJSON().jid);
      expect(await tab("all")).toEqual([
        "unread@lid",
        "answered@lid",
        "1@g.us",
        "fan@lid",
      ]);
      expect(await tab("unread")).toEqual(["unread@lid", "fan@lid"]);
      // The group's message is read, but nobody answered it.
      expect(await tab("waiting")).toEqual(["unread@lid", "1@g.us"]);
      expect(await tab("groups")).toEqual(["1@g.us"]);
      expect(await sut.countUnreadChats(device.accountId)).toBe(2);

      // The date of the last message, both ends included, with a tab.
      const inRange = async (name: "all" | "waiting", from?: Date, to?: Date) =>
        (
          await sut.listInbox(device.accountId, {
            tab: name,
            from,
            to,
            limit: 50,
          })
        ).chats.map((preview) => preview.toJSON().jid);
      expect(await inRange("all", at(2), at(4))).toEqual([
        "answered@lid",
        "1@g.us",
      ]);
      expect(await inRange("waiting", at(2))).toEqual(["unread@lid", "1@g.us"]);
      expect(await inRange("all", undefined, at(1))).toEqual(["fan@lid"]);

      const {
        chats: [first],
        next,
      } = await sut.listInbox(device.accountId, { tab: "all", limit: 1 });
      expect(first?.toJSON().waitingSince).toBe(at(5).toISOString());
      expect(next).toEqual({ at: first!.lastMessageAt, id: first!.id });
      const rest = await sut.listInbox(device.accountId, {
        tab: "all",
        after: next!,
        limit: 50,
      });
      expect(rest.next).toBeNull();
      expect(rest.chats.map((preview) => preview.toJSON().jid)).toEqual([
        "answered@lid",
        "1@g.us",
        "fan@lid",
      ]);

      // The chats a live event names, read again on the tab they are on.
      const named = async (name: "all" | "unread") =>
        (
          await sut.listInbox(device.accountId, {
            tab: name,
            chatIds: [unread.id, answered.id],
            limit: 50,
          })
        ).chats.map((preview) => preview.toJSON().jid);
      expect(await named("all")).toEqual(["unread@lid", "answered@lid"]);
      expect(await named("unread")).toEqual(["unread@lid"]);
    });

    it("a chat with no message is in no list, and is found by its id", async () => {
      const said = await addChat(device, "said@lid", 1);
      // "Nova conversa": nothing was said yet.
      const empty = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "new@lid",
        },
      });
      const jids = async (filter: { chatIds?: string[] }) =>
        (
          await sut.listInbox(device.accountId, {
            tab: "all",
            limit: 50,
            ...filter,
          })
        ).chats.map((preview) => preview.toJSON());
      expect((await jids({})).map(({ jid }) => jid)).toEqual(["said@lid"]);
      const [found, ...rest] = await jids({ chatIds: [empty.id] });
      expect(rest).toEqual([]);
      expect(found).toMatchObject({
        id: empty.id,
        lastMessage: null,
        lastMessageAt: null,
      });
      const both = await sut.listInbox(device.accountId, {
        tab: "all",
        chatIds: [said.id, empty.id],
        limit: 2,
      });
      expect(both.chats.map(({ id }) => id).sort()).toEqual(
        [said.id, empty.id].sort(),
      );
      expect(both.next).toBeNull();
    });

    it("an answer ends the wait, and a later message starts another", async () => {
      const chat = await addChat(device, "a@lid", 3);
      await add(chat, "oi", 1);
      await add(chat, "tem alguém?", 2);
      expect((await chatRow(chat)).waiting_since).toEqual(at(1));
      await add(chat, "sim!", 3, { type: "OUTBOUND" });
      expect((await chatRow(chat)).waiting_since).toBeNull();
      // A message saved late, older than the answer, does not reopen it.
      await add(chat, "atrasada", 2);
      expect((await chatRow(chat)).waiting_since).toBeNull();
      await add(chat, "obrigado", 4);
      expect((await chatRow(chat)).waiting_since).toEqual(at(4));
      // A reaction is no answer.
      await add(chat, "👍", 5, { type: "OUTBOUND", content_type: "reaction" });
      expect((await chatRow(chat)).waiting_since).toEqual(at(4));
    });

    it("an answer saved late, between two messages, leaves the wait at the second", async () => {
      const chat = await addChat(device, "a@lid", 6);
      await add(chat, "oi", 1);
      await add(chat, "alô?", 6);
      expect((await chatRow(chat)).waiting_since).toEqual(at(1));

      await add(chat, "respondi do celular", 4, { type: "OUTBOUND" });

      expect((await chatRow(chat)).waiting_since).toEqual(at(6));
      expect((await chatRow(chat)).answered_at).toEqual(at(4));
    });

    it("the chat that keeps the messages of a merge also keeps the wait", async () => {
      const kept = await addChat(device, "kept@lid", 1);
      const gone = await addChat(device, "gone@lid", 2);
      await add(kept, "nossa resposta", 1, { type: "OUTBOUND" });
      await add(gone, "oi, sou eu de outro número", 2);
      expect((await chatRow(kept)).waiting_since).toBeNull();

      await prisma.$transaction(async (tx) => {
        await tx.message.updateMany({
          where: { chat_id: gone.id },
          data: { chat_id: kept.id },
        });
        await mergeChatActivity(tx, gone.id, kept.id);
      });

      expect((await chatRow(kept)).waiting_since).toEqual(at(2));
    });

    it("finds a chat by a piece of its name without accents, or its number", async () => {
      const ana = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "ana@lid",
          name: "João da Conceição",
          phone: "5511988887777",
          last_message_at: at(1),
        },
      });
      await addChat(device, "b@lid", 2);
      const found = async (search: string) =>
        (
          await sut.listInbox(device.accountId, {
            tab: "all",
            search,
            limit: 50,
          })
        ).chats.map((preview) => preview.id);
      expect(await found("joao da conc")).toEqual([ana.id]);
      expect(await found("CONCEIÇÃO")).toEqual([ana.id]);
      expect(await found("+55 (11) 98888")).toEqual([ana.id]);
      expect(await found("50%")).toEqual([]);
      // A name with a number in it is no phone: "Apto 12" does not bring
      // every chat whose number has a 12.
      const apto = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "apto@lid",
          name: "Apto 12",
          last_message_at: at(3),
        },
      });
      const twelve = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "twelve@lid",
          phone: "5512991234567",
          last_message_at: at(4),
        },
      });
      expect(await found("apto 12")).toEqual([apto.id]);
      expect(await found("(12) 9912")).toEqual([twelve.id]);
      expect(await found("88887")).toEqual([ana.id]);
    });

    it("finds messages by their words, newest first, and not the deleted ones", async () => {
      const chat = await addChat(device, "a@lid", 4);
      const old = await add(chat, "segue o Orçamento revisado", 1);
      const recent = await add(chat, "o orçamento chegou?", 2);
      await add(chat, "bom dia", 3);
      const gone = await add(chat, "orçamento antigo", 4);
      await prisma.message.update({
        where: { id: gone.id },
        data: {
          content: "{}",
          deleted_at: at(5),
          deleted_scope: "EVERYONE",
        },
      });
      await prisma.message.create({
        data: messageOf(await addChat(other, "a@lid", 1), "orçamento", 1),
      });
      const search = async (
        query: string,
        before?: { sentAt: Date; id: string },
      ) =>
        (
          await sut.searchMessages(device.accountId, {
            query,
            before,
            limit: 50,
          })
        ).map((message) => message.id);
      expect(await search("orcamento:*")).toEqual([recent.id, old.id]);
      expect(await search("orc:* & revis:*")).toEqual([old.id]);
      expect(
        await search("orcamento:*", {
          sentAt: recent.occurred_at,
          id: recent.id,
        }),
      ).toEqual([old.id]);
      expect(
        await sut.searchMessages(device.accountId, {
          query: "orcamento:*",
          deviceIds: [other.deviceId],
          limit: 50,
        }),
      ).toEqual([]);
    });

    it("pages after a position, oldest of the newer first, newest first in the page", async () => {
      const chat = await addChat(device, "a@lid", 4);
      const one = await add(chat, "1", 1);
      const two = await add(chat, "2", 2);
      const three = await add(chat, "3", 3);
      const page = await sut.listMessages(device.accountId, device.deviceId, {
        chatId: chat.id,
        after: { sentAt: one.occurred_at, id: one.id },
        limit: 1,
      });
      expect(page.map((message) => message.id)).toEqual([two.id]);
      const both = await sut.listMessages(device.accountId, device.deviceId, {
        chatId: chat.id,
        after: { sentAt: one.occurred_at, id: one.id },
        limit: 5,
      });
      expect(both.map((message) => message.id)).toEqual([three.id, two.id]);
    });

    describe("a deleted chat (F5)", () => {
      const NOW = new Date("2026-12-03T12:00:00.000Z");

      it("leaves the inbox, every tab, the search and the summary", async () => {
        const kept = await addChat(device, "kept@lid", 1);
        const gone = await addChat(device, "gone@lid", 2);
        await add(kept, "oi kept", 1);
        await add(gone, "oi gone", 2);

        expect(await sut.deleteChat(device.accountId, gone.id, NOW)).toBe(true);

        expect((await previews([device.deviceId])).map(({ id }) => id)).toEqual(
          [kept.id],
        );
        expect(
          (await previews([device.deviceId], "gone")).map(({ id }) => id),
        ).toEqual([]);
        for (const tab of ["unread", "waiting"] as const) {
          const page = await sut.listInbox(device.accountId, {
            tab,
            limit: 50,
          });
          expect(page.chats.map((chat) => chat.id)).toEqual([kept.id]);
        }
        expect(await sut.countUnreadChats(device.accountId)).toBe(1);
        expect(await sut.findChatPreviews(device.accountId, [gone.id])).toEqual(
          [],
        );
        const found = await sut.searchMessages(device.accountId, {
          query: "oi:*",
          limit: 50,
        });
        expect(found.map((message) => message.chatId)).toEqual([kept.id]);
        expect(
          (
            await sut.listChats(device.accountId, device.deviceId, {
              limit: 50,
            })
          ).map((chat) => chat.id),
        ).toEqual([kept.id]);
      });

      it("keeps its messages, and a lookup by identity finds it", async () => {
        const gone = await addChat(device, "gone@lid", 1);
        await add(gone, "oi", 1);

        await sut.deleteChat(device.accountId, gone.id, NOW);

        expect(
          await sut.findChat(device.accountId, device.deviceId, "gone@lid"),
        ).not.toBeNull();
        expect(
          await prisma.message.count({ where: { chat_id: gone.id } }),
        ).toBe(1);
      });

      it("is idempotent, and never deletes a chat of another account", async () => {
        const gone = await addChat(device, "gone@lid", 1);
        await sut.deleteChat(device.accountId, gone.id, NOW);
        expect(
          await sut.deleteChat(device.accountId, gone.id, new Date()),
        ).toBe(true);
        expect((await chatRow(gone)).deleted_at).toEqual(NOW);

        const theirs = await addChat(other, "a@lid", 1);
        expect(await sut.deleteChat(device.accountId, theirs.id, NOW)).toBe(
          false,
        );
        expect((await chatRow(theirs)).deleted_at).toBeNull();
      });

      it.each(["INBOUND", "OUTBOUND"] as const)(
        "comes back, with its history, on a new %s message",
        async (type) => {
          const chat = await addChat(device, "back@lid", 1);
          await add(chat, "old", 1);
          await sut.deleteChat(device.accountId, chat.id, NOW);

          await add(
            chat,
            "new",
            5,
            type === "OUTBOUND"
              ? { type, status: "SERVER_ACK", source: "phone" }
              : {},
          );

          expect((await chatRow(chat)).deleted_at).toBeNull();
          const [preview] = await previews([device.deviceId]);
          expect(preview?.id).toBe(chat.id);
          expect(preview?.lastMessage?.content?.text).toBe("new");
          expect(
            await prisma.message.count({ where: { chat_id: chat.id } }),
          ).toBe(2);
        },
      );

      it("reads its inbound messages and ends the wait, so it comes back with no old badge", async () => {
        const chat = await addChat(device, "back@lid", 1);
        await add(chat, "oi", 1);
        await add(chat, "alguém?", 2);
        expect(await chatRow(chat)).toMatchObject({
          unread_count: 2,
          waiting_since: at(1),
        });

        await sut.deleteChat(device.accountId, chat.id, NOW);

        expect(await chatRow(chat)).toMatchObject({
          unread_count: 0,
          waiting_since: null,
        });
        expect(
          await prisma.message.count({
            where: { chat_id: chat.id, read_at: NOW },
          }),
        ).toBe(2);

        await add(chat, "voltei", 5);
        expect(await chatRow(chat)).toMatchObject({
          deleted_at: null,
          unread_count: 1,
          waiting_since: at(5),
        });
      });

      it("a message newer than the request wins: the chat stays, unread", async () => {
        // Its writer moves the chat up with the message, in one transaction.
        const chat = await addChat(device, "race@lid", 5);
        await add(chat, "chegou agora", 5);

        expect(await sut.deleteChat(device.accountId, chat.id, at(3))).toBe(
          true,
        );

        expect(await chatRow(chat)).toMatchObject({
          deleted_at: null,
          unread_count: 1,
          waiting_since: at(5),
        });
      });

      it("does not come back for a reaction", async () => {
        const chat = await addChat(device, "back@lid", 1);
        await sut.deleteChat(device.accountId, chat.id, NOW);
        // One that the person sent.
        await add(chat, "", 5, {
          content_type: "reaction",
          content: reactionContent("👍"),
          target_wa_message_id: "x",
        });
        expect((await chatRow(chat)).deleted_at).toEqual(NOW);
        // Nor for one that we send.
        await add(chat, "", 6, {
          type: "OUTBOUND",
          status: "SERVER_ACK",
          content_type: "reaction",
          content: reactionContent("👍"),
          target_wa_message_id: "x",
        });
        expect((await chatRow(chat)).deleted_at).toEqual(NOW);
      });
    });

    describe("what a send leaves behind", () => {
      const OLD = new Date(Date.UTC(2000, 0, 1));
      const officialChat = (official: SeededDevice) =>
        prisma.chat.create({
          data: {
            account_id: official.accountId,
            device_id: official.deviceId,
            type: "WHATSAPP_OFFICIAL",
            phone: "5511999990000",
          },
        });
      const send = (
        chat: PrismaChat,
        status: NonNullable<MessageData["status"]>,
        data: MessageData = {},
      ) =>
        add(chat, "oi", 1, {
          type: "OUTBOUND",
          status,
          source: "api",
          raw: null,
          outgoing: '{"type":"text"}',
          wa_message_id: null,
          sender_jid: null,
          idempotency_key: randomUUID(),
          request_hash: "h",
          created_at: OLD,
          ...data,
        });
      const row = (id: string) =>
        prisma.message.findUniqueOrThrow({ where: { id } });
      const statusEvents = async (deviceId: string) =>
        (
          await prisma.device_event.findMany({
            where: { device_id: deviceId, type: "message.status" },
            orderBy: { seq: "asc" },
          })
        ).map(({ payload }) => payload);

      describe("failInterruptedSendsInternal", () => {
        const BEFORE = new Date(Date.UTC(2000, 0, 2));
        const NOW = new Date(Date.UTC(2000, 0, 3));

        it("fails what an official or Instagram device left PENDING, and says so", async () => {
          const official = await seedOfficialDevice();
          const instagram = await seedInstagram();
          try {
            const chat = await officialChat(official);
            const direct = await prisma.chat.create({
              data: {
                account_id: instagram.accountId,
                device_id: instagram.deviceId,
                type: "INSTAGRAM",
                igsid: "998877",
              },
            });
            const stuck = await send(chat, "PENDING");
            const reaction = await send(chat, "PENDING", {
              content_type: "reaction",
              content: "{}",
              // The oldest is failed first.
              created_at: new Date(OLD.getTime() + 1000),
            });
            const ours = await send(direct, "PENDING");
            const before = await chatRow(chat);

            // Others run in this database too: at least these three.
            expect(
              await sut.failInterruptedSendsInternal(BEFORE, NOW),
            ).toBeGreaterThanOrEqual(3);
            for (const { id } of [stuck, reaction, ours]) {
              expect(await row(id)).toMatchObject({
                status: "FAILED",
                failed_at: NOW,
                error_code: null,
                error_reason: "interrupted",
                error_details: null,
              });
            }
            const interrupted = (id: string) => ({
              outboxId: id,
              status: "FAILED",
              reason: "interrupted",
              error: {
                reason: "interrupted",
                code: null,
                details: null,
                action: null,
              },
            });
            expect(await statusEvents(official.deviceId)).toEqual([
              interrupted(stuck.id),
              { ...interrupted(reaction.id), messageType: "reaction" },
            ]);
            expect(await statusEvents(instagram.deviceId)).toEqual([
              interrupted(ours.id),
            ]);
            // The chat's line shows it failed; nothing else of it moved.
            expect(await chatRow(chat)).toMatchObject({
              last_message: { id: stuck.id, status: "FAILED" },
              last_message_at: before.last_message_at,
              close_window_at: before.close_window_at,
            });

            // Once failed, it is not failed again.
            await sut.failInterruptedSendsInternal(BEFORE, NOW);
            expect(await statusEvents(official.deviceId)).toHaveLength(2);
          } finally {
            await Promise.all([official.remove(), instagram.remove()]);
          }
        });

        it("leaves what is recent, what is settled, what came, and every QR code device", async () => {
          const official = await seedOfficialDevice();
          try {
            const chat = await officialChat(official);
            const mine = await addChat(device, "a@lid", 1);
            const kept = [
              // Meta may still be answering it.
              await send(chat, "PENDING", { created_at: BEFORE }),
              await send(chat, "SERVER_ACK", { wa_message_id: "wamid.1" }),
              await send(chat, "READ", { wa_message_id: "wamid.2" }),
              await send(chat, "FAILED", { error_reason: "expired" }),
              await add(chat, "oi", 1, { created_at: OLD }),
              // The connector settles its own.
              await send(mine, "PENDING"),
            ];
            const before = await Promise.all(kept.map(({ id }) => row(id)));

            await sut.failInterruptedSendsInternal(BEFORE, NOW);

            expect(await Promise.all(kept.map(({ id }) => row(id)))).toEqual(
              before,
            );
            expect(await statusEvents(official.deviceId)).toEqual([]);
            expect(await statusEvents(device.deviceId)).toEqual([]);
          } finally {
            await official.remove();
          }
        });
      });

      describe("clearRawInternal", () => {
        const BEFORE = new Date(Date.UTC(2000, 0, 2));

        it("empties what a settled old send sent, and keeps what may still leave", async () => {
          const chat = await addChat(device, "a@lid", 1);
          const outgoingOf = async (id: string) => (await row(id)).outgoing;
          const settled = await Promise.all(
            (["SERVER_ACK", "DELIVERY_ACK", "READ", "FAILED"] as const).map(
              (status) => send(chat, status),
            ),
          );
          const waiting = await Promise.all(
            (["PENDING", "SENDING", "UNCERTAIN"] as const).map((status) =>
              send(chat, status),
            ),
          );
          const recent = await send(chat, "READ", { created_at: BEFORE });

          expect(await sut.clearRawInternal(BEFORE)).toBeGreaterThanOrEqual(
            settled.length,
          );

          for (const { id } of settled) expect(await outgoingOf(id)).toBeNull();
          for (const { id } of [...waiting, recent]) {
            expect(await outgoingOf(id)).toBe('{"type":"text"}');
          }
          // Nothing else of the message goes with it.
          expect(await row(settled[0]!.id)).toMatchObject({
            status: "SERVER_ACK",
            content: contentOf("oi"),
            idempotency_key: expect.any(String),
            request_hash: "h",
          });
        });
      });
    });
  },
);
