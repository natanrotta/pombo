import { randomUUID } from "node:crypto";
import type { DeviceEventPayloads, MessageStatus } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import type { Prisma } from "@generated/prisma/client";
import type { UnannouncedSummary } from "@modules/replies/domain/repository/replies-repository.interface";
import {
  noTestDatabase,
  seedDevice,
  type SeededDevice,
  seedOfficialDevice,
} from "@test/database";
import { PrismaRepliesRepository } from "./prisma-replies.repository";

const MINUTE = 60_000;

describe.skipIf(noTestDatabase)("PrismaRepliesRepository (Postgres)", () => {
  const sut = new PrismaRepliesRepository();
  const now = new Date(Math.floor(Date.now() / 1000) * 1000);
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);
  const window = { type: "WHATSAPP" as const, since: ago(600), now };
  let device: SeededDevice;

  const addChat = (jid: string, phone: string | null = null) =>
    prisma.chat.create({
      data: {
        account_id: device.accountId,
        device_id: device.deviceId,
        jid,
        phone,
        is_group: jid.endsWith("@g.us"),
        last_inbound_at: now,
      },
    });
  const chatIdOf = async (jid: string): Promise<string> =>
    (
      await prisma.chat.findUnique({
        where: { device_id_jid: { device_id: device.deviceId, jid } },
      })
    )?.id ?? "unknown";
  const addMessage = async (
    chatJid: string,
    minutesAgo: number,
    data: Partial<Prisma.messageUncheckedCreateInput> = {},
  ): Promise<string> => {
    const chat = await prisma.chat.findUniqueOrThrow({
      where: {
        device_id_jid: { device_id: device.deviceId, jid: chatJid },
      },
    });
    const { id } = await prisma.message.create({
      data: {
        account_id: device.accountId,
        device_id: device.deviceId,
        chat_id: chat.id,
        wa_message_id: randomUUID(),
        sender_jid: "x@lid",
        type: "INBOUND",
        content_type: "text",
        content: "c",
        raw: "r",
        occurred_at: ago(minutesAgo),
        created_at: ago(minutesAgo),
        ...data,
      },
    });
    return id;
  };
  const addSend = async (
    toJid: string,
    minutesAgo: number,
    status: MessageStatus,
    data: { wa_message_id?: string; expires_at?: Date } = {},
  ) =>
    prisma.outbox_message.create({
      data: {
        device_id: device.deviceId,
        idempotency_key: randomUUID(),
        request_hash: "h",
        to_jid: toJid,
        type: "text",
        content: "c",
        status,
        expires_at: new Date(now.getTime() + 60 * MINUTE),
        created_at: ago(minutesAgo),
        ...data,
      },
    });
  const list = (
    overrides: Partial<Parameters<typeof sut.listWaiting>[1]> = {},
  ) =>
    sut.listWaiting(device.deviceId, {
      ...window,
      allowedRecipients: [],
      limit: 10,
      messagesPerChat: 15,
      reserveUntil: null,
      ...overrides,
    });
  const waiting = async (
    overrides: Parameters<typeof list>[0] = {},
  ): Promise<(string | null)[]> =>
    (await list(overrides)).chats.map(({ chat }) => chat.jid);
  const always = ({
    chats,
    waitingSince,
  }: UnannouncedSummary): DeviceEventPayloads["chats.waiting"] => ({
    reason: "chat_limit",
    chats,
    waitingSince: waitingSince.toISOString(),
  });
  const announce = () => sut.announce(device.deviceId, window, always);
  const events = () =>
    prisma.device_event.findMany({
      where: { device_id: device.deviceId },
      orderBy: { seq: "asc" },
    });

  beforeEach(async () => {
    device = await seedDevice();
  });
  afterEach(() => device.remove());

  describe("who waits", () => {
    it("people and groups, the longest wait first", async () => {
      for (const jid of ["ana@lid", "bia@lid", "team@g.us"]) await addChat(jid);
      await addMessage("bia@lid", 5);
      await addMessage("team@g.us", 30);
      await addMessage("ana@lid", 20);
      const { chats } = await list();
      expect(chats.map(({ chat }) => chat.jid)).toEqual([
        "team@g.us",
        "ana@lid",
        "bia@lid",
      ]);
      expect(chats[0]!.waitingSince).toEqual(ago(30));
    });

    it("not after an answer typed on the phone, until they write again", async () => {
      await addChat("ana@lid");
      await addMessage("ana@lid", 20);
      await addMessage("ana@lid", 15, { type: "OUTBOUND" });
      expect(await waiting()).toEqual([]);

      const again = await addMessage("ana@lid", 10);
      const [chat] = (await list()).chats;
      expect(chat).toMatchObject({
        newMessages: 1,
        newMessageIds: [again],
        waitingSince: ago(10),
      });
      expect(chat!.messageIds).toHaveLength(3);
    });

    it("not because of a reaction: it is not a message", async () => {
      const chat = await addChat("ana@lid");
      const answer = await addMessage("ana@lid", 20, { type: "OUTBOUND" });
      await prisma.message_reaction.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          chat_id: chat.id,
          target_wa_message_id: (
            await prisma.message.findUniqueOrThrow({ where: { id: answer } })
          ).wa_message_id!,
          reactor: "ana@lid",
          from_me: false,
          emoji: "👍",
          occurred_at: ago(10),
        },
      });
      expect(await waiting()).toEqual([]);
    });

    it.each<[MessageStatus, boolean]>([
      ["PENDING", false],
      ["SENDING", false],
      ["UNCERTAIN", false],
      ["SERVER_ACK", false],
      ["READ", false],
      ["FAILED", true],
    ])("after a Pingo answer that is %s: %s", async (status, stillWaits) => {
      await addChat("ana@lid");
      await addMessage("ana@lid", 20);
      await addSend("ana@lid", 10, status);
      expect(await waiting()).toEqual(stillWaits ? ["ana@lid"] : []);
    });

    it("again when the answer expired before it left", async () => {
      await addChat("ana@lid");
      await addMessage("ana@lid", 20);
      await addSend("ana@lid", 10, "PENDING", { expires_at: ago(1) });
      expect(await waiting()).toEqual(["ana@lid"]);
    });

    it("who wrote between the moment the answer was accepted and sent", async () => {
      await addChat("ana@lid");
      await addMessage("ana@lid", 30);
      await addSend("ana@lid", 20, "READ", { wa_message_id: "WA-1" });
      const missed = await addMessage("ana@lid", 15);
      await addMessage("ana@lid", 10, {
        type: "OUTBOUND",
        wa_message_id: "WA-1",
      });
      expect((await list()).chats[0]).toMatchObject({
        newMessageIds: [missed],
      });
    });

    it("who wrote before the answer, but only arrived after it", async () => {
      await addChat("ana@lid");
      await addMessage("ana@lid", 30, { created_at: ago(5) });
      await addSend("ana@lid", 20, "READ");
      expect(await waiting()).toEqual(["ana@lid"]);
    });

    it("an answer to the phone counts after the chat moved to its LID", async () => {
      await addChat("ana@lid", "5511999990000");
      await addMessage("ana@lid", 20);
      await addSend("5511999990000@s.whatsapp.net", 10, "READ");
      expect(await waiting()).toEqual([]);
    });

    it("only for messages sent since it was turned on; older ones are context", async () => {
      await addChat("ana@lid");
      await addMessage("ana@lid", 60);
      expect(await waiting({ since: ago(30) })).toEqual([]);

      const fresh = await addMessage("ana@lid", 10);
      const [chat] = (await list({ since: ago(30) })).chats;
      expect(chat).toMatchObject({ newMessages: 1, newMessageIds: [fresh] });
      expect(chat!.messageIds).toHaveLength(2);
    });

    it("only on its own device", async () => {
      const other = await seedDevice();
      try {
        await addChat("ana@lid");
        await addMessage("ana@lid", 10);
        // The same person also has a chat there, with nothing in it.
        await prisma.chat.create({
          data: {
            account_id: other.accountId,
            device_id: other.deviceId,
            jid: "ana@lid",
            last_inbound_at: now,
          },
        });
        expect(
          await sut.listWaiting(other.deviceId, {
            ...window,
            allowedRecipients: [],
            limit: 10,
            messagesPerChat: 15,
            reserveUntil: null,
          }),
        ).toEqual({ chats: [], hasMore: false });
      } finally {
        await other.remove();
      }
    });
  });

  describe("what the agent gets", () => {
    it("always the newest messages, even when all of them are new", async () => {
      await addChat("team@g.us");
      const ids: string[] = [];
      for (let i = 20; i > 0; i--) ids.push(await addMessage("team@g.us", i));
      const [chat] = (await list()).chats;
      expect(chat!.newMessages).toBe(20);
      expect(chat!.messageIds).toEqual(ids.slice(-15));
      expect([...chat!.newMessageIds].sort()).toEqual(ids.slice(-15).sort());
    });

    it("only the recipients the token may answer, by phone or by id", async () => {
      await addChat("ana@lid", "5511999990000");
      await addChat("team@g.us");
      await addChat("bia@lid");
      for (const jid of ["ana@lid", "team@g.us", "bia@lid"]) {
        await addMessage(jid, 10);
      }
      const jids = await waiting({
        allowedRecipients: ["5511999990000", "team@g.us"],
      });
      expect(jids.sort()).toEqual(["ana@lid", "team@g.us"]);
    });

    it("the next chats on the next call, once each, even in parallel", async () => {
      for (const jid of ["a@lid", "b@lid", "c@lid"]) {
        await addChat(jid);
        await addMessage(jid, 10);
      }
      const reserveUntil = new Date(now.getTime() + 10 * MINUTE);
      const pages = await Promise.all(
        [1, 2].map(() => list({ limit: 1, reserveUntil })),
      );
      expect(pages.map(({ hasMore }) => hasMore).sort()).toEqual([true, true]);
      const taken = pages.flatMap(({ chats }) =>
        chats.map(({ chat }) => chat.jid),
      );
      expect(taken.sort()).toEqual(["a@lid", "b@lid"]);
      expect(await list({ limit: 1 })).toMatchObject({ hasMore: false });
      expect(await waiting()).toEqual(["c@lid"]);

      // Nobody answered: they come back.
      const later = new Date(reserveUntil.getTime() + 1);
      expect(await waiting({ now: later })).toHaveLength(3);
    });

    it("looking without reserving changes nothing", async () => {
      await addChat("ana@lid");
      await addMessage("ana@lid", 10);
      await list();
      expect(await waiting()).toEqual(["ana@lid"]);
      expect(
        await prisma.reply_notice.count({
          where: { device_id: device.deviceId },
        }),
      ).toBe(0);
    });
  });

  describe("dismiss", () => {
    it("up to the message the agent read; a newer one brings the chat back", async () => {
      await addChat("ana@lid");
      await addMessage("ana@lid", 20);
      const read = await addMessage("ana@lid", 15);
      const dismiss = async (chatJid: string) =>
        sut.dismiss(device.deviceId, await chatIdOf(chatJid), read, window);
      expect(await dismiss("other@lid")).toBe(0);
      await addChat("bia@lid");
      await addMessage("bia@lid", 30);
      // What was read is in another chat.
      expect(await dismiss("bia@lid")).toBe(0);
      await prisma.message.deleteMany({
        where: { chat: { device_id: device.deviceId, jid: "bia@lid" } },
      });

      const unread = await addMessage("ana@lid", 10);
      expect(await dismiss("ana@lid")).toBe(2);
      expect((await list()).chats[0]).toMatchObject({
        newMessageIds: [unread],
        newMessages: 1,
      });
    });

    it("frees the reservation for what came later", async () => {
      await addChat("ana@lid");
      const read = await addMessage("ana@lid", 15);
      await list({ reserveUntil: new Date(now.getTime() + 10 * MINUTE) });
      await sut.dismiss(
        device.deviceId,
        await chatIdOf("ana@lid"),
        read,
        window,
      );
      expect(await waiting()).toEqual([]);
      await addMessage("ana@lid", 10);
      expect(await waiting()).toEqual(["ana@lid"]);
    });
  });

  describe("announce", () => {
    beforeEach(async () => {
      for (const jid of ["ana@lid", "team@g.us"]) {
        await addChat(jid);
        await addMessage(jid, jid === "ana@lid" ? 20 : 10);
      }
    });

    it("adds one event with no content, even with several processes", async () => {
      const results = await Promise.all([announce(), announce(), announce()]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await events()).toMatchObject([
        {
          type: "chats.waiting",
          payload: {
            reason: "chat_limit",
            chats: 2,
            waitingSince: ago(20).toISOString(),
          },
        },
      ]);
    });

    it("leaves everything as it was when it is too soon", async () => {
      const decide = vi.fn().mockReturnValue(null);
      expect(await sut.announce(device.deviceId, window, decide)).toBe(false);
      expect(decide).toHaveBeenCalledWith({ chats: 2, waitingSince: ago(20) });
      expect(await events()).toEqual([]);
      expect(await announce()).toBe(true);
    });

    it("only once per message: an unanswered chat stays on the list", async () => {
      await announce();
      expect(await announce()).toBe(false);
      expect(await waiting()).toHaveLength(2);

      // The wait restarts at the new message, not at the one already announced.
      await addMessage("ana@lid", 1);
      const decide = vi.fn().mockReturnValue(null);
      await sut.announce(device.deviceId, window, decide);
      expect(decide).toHaveBeenCalledWith({ chats: 1, waitingSince: ago(1) });
    });

    it("not what an agent has, or had and left", async () => {
      const reserveUntil = new Date(now.getTime() + 10 * MINUTE);
      await list({ limit: 1, reserveUntil });
      await addMessage("ana@lid", 1);
      const decide = vi.fn().mockReturnValue(null);
      await sut.announce(device.deviceId, window, decide);
      expect(decide).toHaveBeenLastCalledWith({
        chats: 1,
        waitingSince: ago(10),
      });

      // Once the reservation ends, only the message nobody got counts.
      const later = new Date(reserveUntil.getTime() + 1);
      await sut.announce(device.deviceId, { ...window, now: later }, decide);
      expect(decide).toHaveBeenLastCalledWith({
        chats: 2,
        waitingSince: ago(10),
      });
    });

    it("rolls everything back if the event cannot be saved", async () => {
      // Postgres refuses this character in a JSON.
      const decide = () => ({ broken: "\u0000" }) as never;
      await expect(
        sut.announce(device.deviceId, window, decide),
      ).rejects.toThrow();
      expect(await announce()).toBe(true);
    });
  });

  it("never waits for, or holds, what the connector locks", async () => {
    await addChat("ana@lid");
    const id = await addMessage("ana@lid", 10);
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM chat WHERE device_id = ${device.deviceId} FOR UPDATE`;
      await tx.$executeRaw`SELECT 1 FROM message WHERE device_id = ${device.deviceId} FOR UPDATE`;
      expect(await announce()).toBe(true);
      const reserveUntil = new Date(now.getTime() + MINUTE);
      expect(await waiting({ reserveUntil })).toEqual(["ana@lid"]);
      expect(
        await sut.dismiss(
          device.deviceId,
          await chatIdOf("ana@lid"),
          id,
          window,
        ),
      ).toBe(1);
    });
  });

  it("purges the old notices and goes away with the device", async () => {
    const notice = (created_at: Date) =>
      prisma.reply_notice.create({
        data: {
          message_id: randomUUID(),
          device_id: device.deviceId,
          created_at,
        },
      });
    const old = await notice(new Date("2020-01-01"));
    const recent = await notice(now);
    expect(await sut.purge(new Date("2020-01-02"))).toBeGreaterThanOrEqual(1);
    const left = await prisma.reply_notice.findMany({
      where: { message_id: { in: [old.message_id, recent.message_id] } },
    });
    expect(left.map(({ message_id }) => message_id)).toEqual([
      recent.message_id,
    ]);
  });

  describe("in an official device", () => {
    const official = { ...window, type: "WHATSAPP_OFFICIAL" as const };
    const PHONE = "5511999990000";
    let chatId: string;

    const addOfficialChat = async (phone: string): Promise<string> => {
      const { id } = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          type: "WHATSAPP_OFFICIAL",
          phone,
          last_inbound_at: now,
          close_window_at: ago(1),
        },
      });
      return id;
    };
    const add = async (
      minutesAgo: number,
      data: Partial<Prisma.messageUncheckedCreateInput> = {},
    ): Promise<string> => {
      const { id } = await prisma.message.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          chat_id: chatId,
          wa_message_id: randomUUID(),
          type: "INBOUND",
          content_type: "text",
          content: "c",
          occurred_at: ago(minutesAgo),
          created_at: ago(minutesAgo),
          ...data,
        },
      });
      return id;
    };
    const answer = (minutesAgo: number, status: MessageStatus = "READ") =>
      add(minutesAgo, {
        type: "OUTBOUND",
        status,
        source: "mcp",
        wa_message_id: null,
      });
    const newIds = async (
      overrides: Parameters<typeof list>[0] = {},
    ): Promise<string[]> =>
      (await list({ ...official, ...overrides })).chats.flatMap(
        ({ newMessageIds }) => newMessageIds,
      );

    beforeEach(async () => {
      await device.remove();
      device = await seedOfficialDevice();
      chatId = await addOfficialChat(PHONE);
    });

    it("a person waits, even with the window closed", async () => {
      const id = await add(10);
      expect((await list(official)).chats).toMatchObject([
        { newMessageIds: [id], waitingSince: ago(10) },
      ]);
      const [found] = (await list(official)).chats;
      expect(found!.chat.toJSON()).toMatchObject({
        id: chatId,
        jid: null,
        windowClosesAt: ago(1).toISOString(),
      });
    });

    it.each<[MessageStatus, boolean]>([
      ["PENDING", false],
      ["SENDING", false],
      ["UNCERTAIN", false],
      ["SERVER_ACK", false],
      ["READ", false],
      ["FAILED", true],
    ])("after an answer that is %s: %s", async (status, stillWaits) => {
      const id = await add(20);
      await answer(10, status);
      expect(await newIds()).toEqual(stillWaits ? [id] : []);
    });

    it("a closed window never hides who can still be answered", async () => {
      const closed = await add(60);
      chatId = await addOfficialChat("5511999990001");
      await prisma.chat.update({
        where: { id: chatId },
        data: { close_window_at: new Date(now.getTime() + MINUTE) },
      });
      const open = await add(5);
      expect(await newIds({ limit: 1 })).toEqual([open]);
      expect(await newIds()).toEqual([open, closed]);
    });

    it.each([
      ["expired before it left", -1, true],
      ["can still leave", 1, false],
    ])(
      "after an answer that %s",
      async (_case, expiresInMinutes, stillWaits) => {
        const id = await add(20);
        await prisma.whatsapp_official_outbox.create({
          data: {
            id: await answer(10, "PENDING"),
            device_id: device.deviceId,
            chat_id: chatId,
            idempotency_key: randomUUID(),
            request_hash: "h",
            expires_at: new Date(now.getTime() + expiresInMinutes * MINUTE),
          },
        });
        expect(await newIds()).toEqual(stillWaits ? [id] : []);
      },
    );

    it("our reaction is no answer, and the agent does not get it", async () => {
      const id = await add(20);
      await add(10, {
        type: "OUTBOUND",
        status: "SERVER_ACK",
        source: "mcp",
        content_type: "reaction",
        content: "{}",
      });
      expect(await newIds()).toEqual([id]);
      const [found] = (await list(official)).chats;
      expect(found!.messageIds).toEqual([id]);
    });

    it("an answer whose status is not known counts", async () => {
      await add(20);
      await add(10, { type: "OUTBOUND", status: null });
      expect(await newIds()).toEqual([]);
    });

    it("an answer that failed does not hide the one before it", async () => {
      await add(30);
      await answer(20);
      await answer(10, "FAILED");
      expect(await newIds()).toEqual([]);
    });

    it("what was stored after the answer waits, whenever it was sent", async () => {
      await add(30);
      await answer(20);
      const late = await add(25, { created_at: ago(5) });
      const next = await add(10);
      expect((await newIds()).sort()).toEqual([late, next].sort());
    });

    it("never for a comment or a mention, and our public answer answers no direct message", async () => {
      // The same SQL serves Instagram, which saves its posts' messages so.
      await add(15, { content_type: "comment", wa_message_id: "comment:1" });
      await add(14, { content_type: "mention", wa_message_id: "mention:2" });
      expect(await newIds()).toEqual([]);
      const direct = await add(10);
      await add(5, {
        type: "OUTBOUND",
        status: "SERVER_ACK",
        source: "dashboard",
        content_type: "comment",
        wa_message_id: "comment:3",
      });
      expect(await newIds()).toEqual([direct]);
    });

    it("not a notice, nor what came before it was turned on", async () => {
      await add(15, { content_type: "system" });
      await add(60);
      expect(await newIds({ since: ago(30) })).toEqual([]);
    });

    it("a token may be limited by the chat's id or by the phone", async () => {
      const id = await add(10);
      for (const allowed of [chatId, PHONE]) {
        expect(await newIds({ allowedRecipients: [allowed] })).toEqual([id]);
      }
      expect(await newIds({ allowedRecipients: ["551"] })).toEqual([]);
    });

    it("is reserved, announced once and dismissed like the others", async () => {
      const id = await add(10);
      const announceIt = () => sut.announce(device.deviceId, official, always);
      expect(await announceIt()).toBe(true);
      expect(await announceIt()).toBe(false);
      expect(await events()).toMatchObject([
        { type: "chats.waiting", payload: { chats: 1 } },
      ]);

      const reserveUntil = new Date(now.getTime() + 10 * MINUTE);
      expect(await newIds({ reserveUntil })).toEqual([id]);
      expect(await newIds({ reserveUntil })).toEqual([]);

      const other = await addOfficialChat("5511999990001");
      expect(await sut.dismiss(device.deviceId, other, id, official)).toBe(0);
      expect(await sut.dismiss(device.deviceId, chatId, id, official)).toBe(1);
      const later = new Date(reserveUntil.getTime() + 1);
      expect(await newIds({ now: later })).toEqual([]);
      const again = await add(1);
      expect(await newIds({ now: later })).toEqual([again]);
    });
  });
});
