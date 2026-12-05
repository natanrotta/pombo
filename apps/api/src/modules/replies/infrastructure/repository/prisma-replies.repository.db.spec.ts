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
  /** A send of Pingo: a message of its chat from the moment it is accepted. */
  const addSend = async (
    chatJid: string,
    minutesAgo: number,
    status: MessageStatus,
    data: Partial<Prisma.messageUncheckedCreateInput> = {},
  ): Promise<string> =>
    addMessage(chatJid, minutesAgo, {
      type: "OUTBOUND",
      status,
      source: "api",
      sender_jid: null,
      wa_message_id: null,
      raw: null,
      outgoing: "c",
      idempotency_key: randomUUID(),
      request_hash: "h",
      expires_at: new Date(now.getTime() + 60 * MINUTE),
      ...data,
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
      // As every channel stores it: a row of `message`, which no read of
      // the chat counts as one.
      await prisma.message.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          chat_id: chat.id,
          type: "INBOUND",
          content_type: "reaction",
          content: JSON.stringify({ reaction: { emoji: "👍" } }),
          wa_message_id: "reaction-1",
          target_wa_message_id: (
            await prisma.message.findUniqueOrThrow({ where: { id: answer } })
          ).wa_message_id!,
          reply_to_message_id: answer,
          sender_jid: "ana@lid",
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
      // Accepted 20 minutes ago, and only left 10 minutes ago: its row is of
      // when it was accepted.
      await addSend("ana@lid", 20, "READ", { wa_message_id: "WA-1" });
      const missed = await addMessage("ana@lid", 15);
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
      // Queued to the phone JID: the connector moved its chat, with the send
      // in it, to the LID (`mergePhoneChat`). A send is of the chat it is in.
      await addSend("ana@lid", 10, "READ");
      expect(await waiting()).toEqual([]);
    });

    it("an answer typed on the phone answers by when it was sent, not stored", async () => {
      await addChat("ana@lid");
      await addMessage("ana@lid", 20);
      // Sent 15 minutes ago, and only synced now.
      await addMessage("ana@lid", 15, {
        type: "OUTBOUND",
        source: "phone",
        created_at: ago(1),
      });
      expect(await waiting()).toEqual([]);

      // Written after it, although stored before it: it still waits.
      const after = await addMessage("ana@lid", 10);
      expect((await list()).chats[0]).toMatchObject({
        newMessageIds: [after],
        waitingSince: ago(10),
      });
    });

    it.each(["reaction", "revoke"] as const)(
      "our %s is no answer: its row is no message of the chat",
      async (contentType) => {
        await addChat("ana@lid");
        const id = await addMessage("ana@lid", 20);
        for (const status of ["PENDING", "SERVER_ACK"] as const) {
          await addSend("ana@lid", 10, status, {
            content_type: contentType,
            content: "{}",
          });
        }
        expect((await list()).chats[0]).toMatchObject({
          newMessageIds: [id],
          messageIds: [id],
        });
      },
    );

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
        await prisma.chat.findFirstOrThrow({
          where: { device_id: device.deviceId, jid: "ana@lid" },
        }),
      ).toMatchObject({
        announced_at: null,
        reserved_until: null,
        dismissed_at: null,
      });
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

  const everyChange = async (id: string): Promise<void> => {
    expect(await announce()).toBe(true);
    const reserveUntil = new Date(now.getTime() + MINUTE);
    expect(await waiting({ reserveUntil })).toEqual(["ana@lid"]);
    expect(
      await sut.dismiss(device.deviceId, await chatIdOf("ana@lid"), id, window),
    ).toBe(1);
  };

  it("never waits for the messages that the connector locks", async () => {
    await addChat("ana@lid");
    const id = await addMessage("ana@lid", 10);
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM message WHERE device_id = ${device.deviceId} FOR UPDATE`;
      await everyChange(id);
    });
  });

  // What is announced, reserved and dismissed is on the chat, which whoever
  // stores a message holds for as long as its transaction: a change waits for
  // it, and then sees what it stored.
  it("waits for a chat that the connector holds, then goes on", async () => {
    await addChat("ana@lid");
    const id = await addMessage("ana@lid", 10);
    let isFree = false;
    const held = prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM chat WHERE device_id = ${device.deviceId} FOR UPDATE`;
      await new Promise((resolve) => setTimeout(resolve, 300));
      isFree = true;
    });
    // The lock is taken before the change starts.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await announce()).toBe(true);
    expect(isFree).toBe(true);
    await held;
    expect(await announce()).toBe(false);
    const reserveUntil = new Date(now.getTime() + MINUTE);
    expect(await waiting({ reserveUntil })).toEqual(["ana@lid"]);
    expect(
      await sut.dismiss(device.deviceId, await chatIdOf("ana@lid"), id, window),
    ).toBe(1);
  });

  it("takes several chats in the order of their ids, as a merge does", async () => {
    const jids = ["a@lid", "b@lid", "c@lid", "d@lid"];
    for (const jid of jids) {
      await addChat(jid);
      await addMessage(jid, 10);
    }
    const ids = (await Promise.all(jids.map(chatIdOf))).sort();
    // The connector's merge: two chats, locked by id, one after the other.
    const merges = [0, 1, 2].map((round) =>
      prisma.$transaction(async (tx) => {
        for (const id of [ids[round]!, ids[round + 1]!]) {
          await tx.$executeRaw`SELECT 1 FROM chat WHERE id = ${id} FOR UPDATE`;
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
      }),
    );
    const reserveUntil = new Date(now.getTime() + MINUTE);
    // Whichever of the two goes first, neither deadlocks with a merge.
    const [, reserved] = await Promise.all([
      announce(),
      waiting({ reserveUntil }),
      ...merges,
    ]);
    expect([...reserved].sort()).toEqual(jids);
    expect(await waiting()).toEqual([]);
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
        idempotency_key: randomUUID(),
        request_hash: "h",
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
        await prisma.message.update({
          where: { id: await answer(10, "PENDING") },
          data: {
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
