import { prisma } from "@core/database/prisma/prisma-client";
import { PrismaConversationsRepository } from "@modules/conversations/infrastructure/repository/prisma-conversations.repository";
import { PrismaRepliesRepository } from "@modules/replies/infrastructure/repository/prisma-replies.repository";
import {
  eventTypes,
  instagramMessage,
  seedInstagram,
} from "@modules/instagram/test/instagram.seed";
import { readInstagramWebhook } from "@modules/instagram/domain/value-object/instagram-webhook";
import { noTestDatabase } from "@test/database";
import { PrismaInstagramInboxRepository } from "./prisma-instagram-inbox.repository";
import { PrismaInstagramSendsRepository } from "./prisma-instagram-sends.repository";

describe.skipIf(noTestDatabase)("PrismaInstagramInboxRepository", () => {
  const sut = new PrismaInstagramInboxRepository();
  const sends = new PrismaInstagramSendsRepository();
  const conversations = new PrismaConversationsRepository();
  let target: Awaited<ReturnType<typeof seedInstagram>>;

  beforeEach(async () => {
    target = await seedInstagram();
  });
  afterEach(() => target.remove());

  /** A text Pingo is sending: PENDING until Meta answers. */
  const beginSend = async (
    chatId: string,
    idempotencyKey: string,
    text = "olá",
    source: "api" | "dashboard" | "mcp" = "api",
  ) => {
    const outgoing = { kind: "text" as const, text };
    const { message } = await sends.begin({
      accountId: target.accountId,
      deviceId: target.deviceId,
      chatId,
      idempotencyKey,
      requestHash: "h",
      source,
      sentByUserId: null,
      outgoing,
      contentType: "text",
      content: { text },
      mediaUploadId: null,
      replyToMessageId: null,
      now: new Date(),
    });
    return { id: message.id, deviceId: target.deviceId, outgoing };
  };
  const sentOf = (chatId: string) =>
    prisma.message.findMany({
      where: { chat_id: chatId, type: "OUTBOUND" },
      orderBy: { created_at: "asc" },
    });

  const messagesOf = (chatId: string) =>
    prisma.message.findMany({
      where: { chat_id: chatId },
      orderBy: { occurred_at: "asc" },
    });

  it("the person waits since their message, until the account answers", async () => {
    const minute = (m: number) => new Date(Date.UTC(2026, 0, 1, 12, m));
    const chatOf = (id: string) =>
      prisma.chat.findUniqueOrThrow({ where: { id } });
    const { chatId } = await sut.saveMessage(
      target,
      instagramMessage({ occurredAt: minute(1) }),
    );
    // Meta sent it again: nothing moves.
    await sut.saveMessage(target, instagramMessage({ occurredAt: minute(1) }));
    expect(await chatOf(chatId)).toMatchObject({
      waiting_since: minute(1),
      answered_at: null,
      has_post_messages: false,
    });

    // Typed on the Instagram app: it arrives as an echo, and it is an answer.
    await sut.saveMessage(
      target,
      instagramMessage({ mid: "m-app", isEcho: true, occurredAt: minute(2) }),
    );
    expect(await chatOf(chatId)).toMatchObject({
      waiting_since: null,
      answered_at: minute(2),
    });

    await sut.saveMessage(
      target,
      instagramMessage({ mid: "m-3", occurredAt: minute(3) }),
    );
    expect(await chatOf(chatId)).toMatchObject({ waiting_since: minute(3) });
  });

  it("saves a message once, opens the window and counts it as unread", async () => {
    const first = await sut.saveMessage(target, instagramMessage());
    const again = await sut.saveMessage(target, instagramMessage());
    expect(first).toMatchObject({ outcome: "done", needsProfile: true });
    expect(again).toMatchObject({ chatId: first.chatId, needsProfile: true });
    expect(await messagesOf(first.chatId)).toHaveLength(1);
    const chat = await prisma.chat.findUniqueOrThrow({
      where: { id: first.chatId },
    });
    expect(chat.close_window_at!.getTime()).toBeGreaterThan(Date.now());
    expect(chat.unread_count).toBe(1);
    expect(await eventTypes(target.deviceId)).toEqual(["message.received"]);
    // A name alone does not join their comments: Meta is asked again.
    await sut.saveProfile(target.deviceId, first.chatId, {
      name: "Ana",
      username: null,
    });
    const nameless = await sut.saveMessage(
      target,
      instagramMessage({ mid: "m-1b" }),
    );
    expect(nameless.needsProfile).toBe(true);
    // Once the person has a username, nobody asks Meta again.
    await sut.saveProfile(target.deviceId, first.chatId, {
      name: "Ana",
      username: "ana",
    });
    const named = await sut.saveMessage(
      target,
      instagramMessage({ mid: "m-2" }),
    );
    expect(named.needsProfile).toBe(false);
  });

  it("one row per file, a URL for each, and a deletion empties them all", async () => {
    const at = new Date();
    const { chatId } = await sut.saveMessage(
      target,
      instagramMessage({
        mid: "m2",
        occurredAt: at,
        parts: [
          {
            mid: "m2",
            type: "image",
            content: { media: {} },
            mediaUrl: "https://cdn.fbsbx.com/a",
            occurredAt: at,
          },
          {
            mid: "m2#1",
            type: "interactive",
            content: { instagram: { context: "story_mention" } },
            mediaUrl: "https://x.fbcdn.net/s",
            occurredAt: new Date(at.getTime() + 1),
          },
        ],
      }),
    );
    const rows = await messagesOf(chatId);
    expect(rows.map((row) => row.wa_message_id)).toEqual(["m2", "m2#1"]);
    expect(await sut.findMediaUrl(target.deviceId, rows[0]!.id)).toBe(
      "https://cdn.fbsbx.com/a",
    );

    await sut.saveMessage(
      target,
      instagramMessage({ mid: "m2", isDeleted: true, parts: [] }),
    );
    for (const row of await messagesOf(chatId)) {
      expect(row).toMatchObject({
        content: "{}",
        content_type: "system",
        raw: null,
        has_media: false,
      });
      expect(row.deleted_at).not.toBeNull();
    }
    expect(await sut.findMediaUrl(target.deviceId, rows[0]!.id)).toBeNull();
    const chat = await prisma.chat.findUniqueOrThrow({ where: { id: chatId } });
    expect(chat.unread_count).toBe(0);
  });

  it("an older edit never undoes a newer one, and an unknown message waits", async () => {
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    const later = new Date(Date.now() + 5000);
    const edit = (
      text: string | null,
      occurredAt: Date,
      mid = "m1",
      peer = "998877",
    ) => sut.saveEdit(target, { peer, mid, text, occurredAt });
    expect(await edit("oi!!", later)).toBe("done");
    expect(await edit("oi!", new Date())).toBe("done");
    const [row] = await messagesOf(chatId);
    expect(JSON.parse(row!.content).text).toBe("oi!!");
    expect(row!.edited_at).toEqual(later);
    expect(await edit("x", new Date(), "unknown")).toBe("unknown");
    expect(await edit("x", new Date(), "m1", "stranger")).toBe("unknown");

    // Meta sent no text: the message is marked as edited, and keeps its text.
    const latest = new Date(Date.now() + 10_000);
    expect(await edit(null, latest)).toBe("done");
    const [kept] = await messagesOf(chatId);
    expect(JSON.parse(kept!.content).text).toBe("oi!!");
    expect(kept!.edited_at).toEqual(latest);
  });

  describe("reactions", () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute));
    const react = (emoji: string, minute: number, mid = "m2") =>
      sut.saveReaction(target, {
        peer: "998877",
        mid,
        emoji,
        occurredAt: at(minute),
      });
    const twoFiles = () =>
      sut.saveMessage(
        target,
        instagramMessage({
          mid: "m2",
          occurredAt: at(0),
          // As the webhook reads them: each file one millisecond later.
          parts: ["m2", "m2#1"].map((mid, index) => ({
            mid,
            type: "image" as const,
            content: { media: {} },
            mediaUrl: null,
            occurredAt: new Date(at(0).getTime() + index),
          })),
        }),
      );

    it("wait for the chat of the person, and are never a message", async () => {
      expect(await react("❤️", 1)).toBe("unknown");
      const { chatId } = await twoFiles();
      const before = await prisma.chat.findUniqueOrThrow({
        where: { id: chatId },
      });
      expect(await react("❤️", 1)).toBe("done");
      const chat = await prisma.chat.findUniqueOrThrow({
        where: { id: chatId },
      });
      expect(await messagesOf(chatId)).toHaveLength(2);
      expect(chat).toMatchObject({
        last_message: before.last_message,
        unread_count: 2,
        close_window_at: before.close_window_at,
        last_message_at: at(1),
      });
      expect(await eventTypes(target.deviceId)).toEqual([
        "message.received",
        "message.received",
        "message.reaction",
      ]);
    });

    it("go on the first file of their message; the newest wins, an unreact removes it", async () => {
      const { chatId } = await twoFiles();
      await sut.saveProfile(target.deviceId, chatId, {
        name: "Ana",
        username: "ana",
      });
      await react("❤️", 3);
      await react("👍", 2);
      await react("❤️", 3);
      const page = await conversations.listMessages(
        target.accountId,
        target.deviceId,
        {
          chatId,
          limit: 10,
        },
      );
      expect(
        page.map((message) => {
          const { waMessageId, reactions } = message.toJSON();
          return [waMessageId, reactions];
        }),
      ).toEqual([
        ["m2#1", []],
        [
          "m2",
          [
            {
              emoji: "❤️",
              fromMe: false,
              senderName: "Ana",
              reactedAt: at(3).toISOString(),
            },
          ],
        ],
      ]);
      const event = await prisma.device_event.findFirstOrThrow({
        where: { device_id: target.deviceId, type: "message.reaction" },
      });
      expect(event.payload).toEqual({
        chatId,
        chatJid: null,
        messageId: page[1]!.id,
        targetWaMessageId: "m2",
        emoji: "❤️",
        fromMe: false,
        sender: "998877",
        senderName: "Ana",
      });

      await react("", 4);
      // A tombstone keeps the order (a late ❤️ stays removed); no read shows it.
      await react("❤️", 3);
      expect(
        await prisma.message_reaction.findMany({
          where: { chat_id: chatId },
          select: { emoji: true },
        }),
      ).toEqual([{ emoji: "" }]);
      expect(
        (
          await conversations.listMessages(target.accountId, target.deviceId, {
            chatId,
            limit: 10,
          })
        ).map((message) => message.toJSON().reactions),
      ).toEqual([[], []]);
      expect(
        (await eventTypes(target.deviceId)).filter(
          (type) => type === "message.reaction",
        ),
      ).toHaveLength(2);
    });
  });

  it("a postback delivered twice is one message", async () => {
    const tap = () => {
      const [item] = readInstagramWebhook({
        object: "instagram",
        entry: [
          {
            id: target.instagramId,
            time: 1796168963,
            messaging: [
              {
                sender: { id: "998877" },
                recipient: { id: target.instagramId },
                timestamp: 1796168963123,
                postback: { mid: "m9", title: "Ver pedido", payload: "order" },
              },
            ],
          },
        ],
      })!;
      if (item?.kind !== "message") throw new Error("not a message");
      return item.message;
    };
    const first = await sut.saveMessage(target, tap());
    await sut.saveMessage(target, tap());
    const saved = await messagesOf(first.chatId);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      wa_message_id: "postback:m9:1796168963123",
      content_type: "interactive",
    });
  });

  it("an echo waits for its send, then is not saved twice", async () => {
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    const send = await beginSend(chatId, "key-1");
    const echo = instagramMessage({ mid: "out-1", isEcho: true, text: "olá" });
    // Meta did not answer the send yet: nothing says whose echo this is.
    expect((await sut.saveMessage(target, echo)).outcome).toBe("unknown");
    expect(await sentOf(chatId)).toHaveLength(1);
    await sends.complete(send, "out-1");
    expect((await sut.saveMessage(target, echo)).outcome).toBe("done");
    const sent = await sentOf(chatId);
    expect(sent).toHaveLength(1);
    // Instagram never says "delivered": accepted by Meta, it is.
    expect(sent[0]).toMatchObject({
      id: send.id,
      status: "DELIVERY_ACK",
      source: "api",
    });
    expect(sent[0]!.delivered_at).not.toBeNull();
    expect(await eventTypes(target.deviceId)).toEqual([
      "message.received",
      "message.sent:pingo",
    ]);
  });

  it("a receipt never reaches a send Meta did not answer yet, and reaches it after", async () => {
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    const send = await beginSend(chatId, "key-read-first");
    const seen = () =>
      sut.saveReceipt(target, {
        peer: "998877",
        status: "READ",
        mids: [],
        watermark: new Date(Date.now() + 1_000),
      });
    const row = () =>
      prisma.message.findUniqueOrThrow({ where: { id: send.id } });
    // Not sent yet: nobody can have seen it.
    await seen();
    expect(await row()).toMatchObject({ status: "PENDING", read_at: null });
    await sends.complete(send, "out-read-first");
    await seen();
    expect(await row()).toMatchObject({
      status: "READ",
      wa_message_id: "out-read-first",
    });
    // And a result that comes again never takes it back.
    await sends.complete(send, "out-read-first");
    expect((await row()).status).toBe("READ");
  });

  it("only its id says that an echo is a message Pingo sent", async () => {
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    const send = await beginSend(chatId, "key-3", "olá", "dashboard");
    // What Meta's send answers: "new_ig_dm_item:…" in base64.
    await sends.complete(send, "bmV3X2lnX2RtX2l0ZW06MTpzZW5k");
    const own = instagramMessage({
      mid: "bmV3X2lnX2RtX2l0ZW06MTpzZW5k",
      isEcho: true,
      text: "olá",
    });
    expect((await sut.saveMessage(target, own)).outcome).toBe("done");
    expect((await sut.saveMessage(target, own)).outcome).toBe("done");
    const sent = await sentOf(chatId);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      id: send.id,
      source: "dashboard",
      wa_message_id: "bmV3X2lnX2RtX2l0ZW06MTpzZW5k",
    });

    // The same text under another id is no message of ours: nothing matches
    // by what it says. It was typed on the app.
    const typed = instagramMessage({
      mid: "aWdfZG1faXRlbToxOmVjaG8",
      isEcho: true,
      text: "olá",
    });
    expect((await sut.saveMessage(target, typed)).outcome).toBe("done");
    expect((await sut.saveMessage(target, typed)).outcome).toBe("done");
    expect(await sentOf(chatId)).toMatchObject([
      { id: send.id, wa_message_id: "bmV3X2lnX2RtX2l0ZW06MTpzZW5k" },
      {
        source: "phone",
        status: "DELIVERY_ACK",
        wa_message_id: "aWdfZG1faXRlbToxOmVjaG8",
        idempotency_key: null,
      },
    ]);
  });

  it("the same text sent twice: each echo is the send that has its id", async () => {
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    const older = await beginSend(chatId, "key-a", "olá", "dashboard");
    await sends.complete(older, "bmV3X2Ffb2xk");
    const newer = await beginSend(chatId, "key-b", "olá", "dashboard");
    await sends.complete(newer, "bmV3X2JfbmV3");

    for (const mid of ["bmV3X2JfbmV3", "bmV3X2Ffb2xk"]) {
      expect(
        (
          await sut.saveMessage(
            target,
            instagramMessage({ mid, isEcho: true, text: "olá" }),
          )
        ).outcome,
      ).toBe("done");
    }
    expect(await sentOf(chatId)).toMatchObject([
      { id: older.id, wa_message_id: "bmV3X2Ffb2xk", source: "dashboard" },
      { id: newer.id, wa_message_id: "bmV3X2JfbmV3", source: "dashboard" },
    ]);
  });

  it("an echo while a send of the chat waits for Meta waits too, and stores nothing", async () => {
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    const send = await beginSend(chatId, "key-2", "tudo bem?", "dashboard");
    const echo = instagramMessage({
      mid: "out-2",
      isEcho: true,
      text: "tudo bem?",
    });
    expect((await sut.saveMessage(target, echo)).outcome).toBe("unknown");
    // Whatever it says: another text waits just the same.
    expect(
      (
        await sut.saveMessage(
          target,
          instagramMessage({ mid: "out-x", isEcho: true, text: "pelo app" }),
        )
      ).outcome,
    ).toBe("unknown");
    expect(await sentOf(chatId)).toMatchObject([
      { id: send.id, status: "PENDING", wa_message_id: null },
    ]);
    expect(await eventTypes(target.deviceId)).toEqual(["message.received"]);
  });

  it("at its last attempt, an echo nobody claimed was typed on the app", async () => {
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    const send = await beginSend(chatId, "key-2", "tudo bem?", "dashboard");
    const echo = instagramMessage({
      mid: "out-2",
      isEcho: true,
      text: "tudo bem?",
    });
    expect(
      (await sut.saveMessage(target, echo, { isLastAttempt: true })).outcome,
    ).toBe("done");
    const stored = await prisma.message.findFirstOrThrow({
      where: { chat_id: chatId, wa_message_id: "out-2" },
    });
    expect(stored).toMatchObject({
      type: "OUTBOUND",
      source: "phone",
      status: "DELIVERY_ACK",
      idempotency_key: null,
    });
    // The send is left as it was: nothing took it over.
    expect(
      await prisma.message.findUniqueOrThrow({ where: { id: send.id } }),
    ).toMatchObject({ status: "PENDING", wa_message_id: null });
    const sent = await prisma.device_event.findMany({
      where: { device_id: target.deviceId, type: "message.sent" },
    });
    expect(sent.map(({ payload }) => payload)).toEqual([
      expect.objectContaining({ messageId: stored.id, origin: "phone" }),
    ]);
    // And once saved, the same echo is nothing new.
    expect((await sut.saveMessage(target, echo)).outcome).toBe("done");
    expect(await sentOf(chatId)).toHaveLength(2);
  });

  it("with nothing waiting, an echo no row has was typed on the app", async () => {
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    // What is settled holds no echo: one Meta took, one that failed, and a
    // reaction that still waits (it has no echo of its own).
    const done = await beginSend(chatId, "key-done");
    await sends.complete(done, "out-1");
    const failed = await beginSend(chatId, "key-failed");
    await sends.fail(
      failed,
      { code: 100, reason: "invalid_request", details: null },
      new Date(),
    );
    await sends.begin({
      accountId: target.accountId,
      deviceId: target.deviceId,
      chatId,
      idempotencyKey: "key-react",
      requestHash: "h",
      source: "api",
      sentByUserId: null,
      outgoing: { kind: "reaction", mid: "m1", react: true },
      contentType: "reaction",
      content: {},
      mediaUploadId: null,
      replyToMessageId: null,
      now: new Date(),
    });

    expect(
      (
        await sut.saveMessage(
          target,
          instagramMessage({ mid: "out-3", isEcho: true, text: "pelo app" }),
        )
      ).outcome,
    ).toBe("done");
    expect(
      await prisma.message.findFirstOrThrow({
        where: { wa_message_id: "out-3" },
      }),
    ).toMatchObject({
      type: "OUTBOUND",
      source: "phone",
      status: "DELIVERY_ACK",
    });
    expect(await eventTypes(target.deviceId)).toContain("message.sent:phone");
  });

  it("receipts move our messages forward up to their watermark, never back", async () => {
    const t0 = new Date("2026-01-01T10:00:00Z");
    const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000);
    const { chatId } = await sut.saveMessage(
      target,
      instagramMessage({ occurredAt: t0 }),
    );
    for (const [mid, second] of [
      ["out-a", 10],
      ["out-b", 20],
      ["out-c", 30],
    ] as const) {
      await sut.saveMessage(
        target,
        instagramMessage({ mid, isEcho: true, occurredAt: at(second) }),
      );
    }
    // An echo is delivered already (Instagram sends no delivery); these are
    // only sent, to follow Messenger's receipts should Instagram send them.
    await prisma.message.updateMany({
      where: { chat_id: chatId, type: "OUTBOUND" },
      data: { status: "SERVER_ACK", delivered_at: null },
    });
    const statuses = async () =>
      Object.fromEntries(
        (
          await prisma.message.findMany({
            where: { chat_id: chatId, type: "OUTBOUND" },
          })
        ).map((row) => [
          row.wa_message_id,
          [row.status, row.delivered_at?.getTime() ?? null, row.read_at],
        ]),
      );

    expect(
      await sut.saveReceipt(target, {
        peer: "998877",
        status: "DELIVERY_ACK",
        mids: [],
        watermark: at(20),
      }),
    ).toBe("done");
    expect(await statuses()).toEqual({
      "out-a": ["DELIVERY_ACK", at(20).getTime(), null],
      "out-b": ["DELIVERY_ACK", at(20).getTime(), null],
      "out-c": ["SERVER_ACK", null, null],
    });

    // Seen by its newest message: the ones before it are seen too. A read one
    // was delivered, and keeps the first time it was.
    await sut.saveReceipt(target, {
      peer: "998877",
      status: "READ",
      mids: ["out-b"],
      watermark: at(15),
    });
    expect(await statuses()).toEqual({
      "out-a": ["READ", at(20).getTime(), at(15)],
      "out-b": ["READ", at(20).getTime(), at(15)],
      "out-c": ["SERVER_ACK", null, null],
    });

    // A late delivery changes only what it moves forward.
    await sut.saveReceipt(target, {
      peer: "998877",
      status: "DELIVERY_ACK",
      mids: ["out-c"],
      watermark: at(25),
    });
    expect(await statuses()).toEqual({
      "out-a": ["READ", at(20).getTime(), at(15)],
      "out-b": ["READ", at(20).getTime(), at(15)],
      "out-c": ["DELIVERY_ACK", at(25).getTime(), null],
    });

    // Nobody's chat: nothing to wait for.
    expect(
      await sut.saveReceipt(target, {
        peer: "111",
        status: "READ",
        mids: [],
        watermark: at(40),
      }),
    ).toBe("done");
  });

  it("a private answer starts the chat once, without opening the window, in either order", async () => {
    await sut.saveSentMessage(target, {
      person: "555",
      interactionId: "no-interaction",
      username: null,
      mid: "pr-1",
      text: "oi",
      source: "dashboard",
      sentByUserId: null,
      occurredAt: new Date(),
    });
    await sut.saveMessage(
      target,
      instagramMessage({ mid: "pr-1", peer: "555", isEcho: true }),
    );
    const chat = await prisma.chat.findFirstOrThrow({
      where: { device_id: target.deviceId, igsid: "555" },
    });
    expect(chat.close_window_at).toBeNull();
    expect(await messagesOf(chat.id)).toEqual([
      expect.objectContaining({ source: "dashboard" }),
    ]);

    await sut.saveMessage(
      target,
      instagramMessage({ mid: "pr-2", peer: "556", isEcho: true }),
    );
    await sut.saveSentMessage(target, {
      person: "556",
      interactionId: "no-interaction",
      username: null,
      mid: "pr-2",
      text: "oi",
      source: "mcp",
      sentByUserId: null,
      occurredAt: new Date(),
    });
    const late = await prisma.message.findMany({
      where: { wa_message_id: "pr-2" },
    });
    expect(late).toEqual([expect.objectContaining({ source: "mcp" })]);
  });

  it("the inbox lists them and finds them by username", async () => {
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    await sut.saveProfile(target.deviceId, chatId, {
      name: "Ana",
      username: "ana.silva",
    });
    const found = await conversations.listChats(
      target.accountId,
      target.deviceId,
      {
        search: "@ana.s",
        limit: 10,
      },
    );
    expect(found.map((chat) => chat.toJSON())).toEqual([
      expect.objectContaining({
        id: chatId,
        type: "INSTAGRAM",
        name: "Ana",
        username: "ana.silva",
        jid: null,
      }),
    ]);
    expect(await sut.markRead(target.deviceId, chatId, new Date())).toBe(1);
  });

  it("a chat waits for an answer until one is accepted in its queue", async () => {
    const replies = new PrismaRepliesRepository();
    const window = () => ({
      type: "INSTAGRAM" as const,
      since: new Date(Date.now() - 3600_000),
      now: new Date(),
      allowedRecipients: [],
      limit: 10,
      messagesPerChat: 15,
      reserveUntil: null,
    });
    const { chatId } = await sut.saveMessage(target, instagramMessage());
    const waiting = await replies.listWaiting(target.deviceId, window());
    expect(waiting.chats.map(({ chat }) => chat.toJSON())).toEqual([
      expect.objectContaining({ id: chatId, type: "INSTAGRAM", jid: null }),
    ]);
    // Once the window closes nothing can be sent, so it waits for nobody.
    const closesAt = (
      await prisma.chat.findUniqueOrThrow({ where: { id: chatId } })
    ).close_window_at;
    await prisma.chat.update({
      where: { id: chatId },
      data: { close_window_at: new Date(Date.now() - 1000) },
    });
    expect(
      (await replies.listWaiting(target.deviceId, window())).chats,
    ).toEqual([]);
    await prisma.chat.update({
      where: { id: chatId },
      data: { close_window_at: closesAt },
    });
    await beginSend(chatId, "key-w", "já respondo", "mcp");
    expect(
      (await replies.listWaiting(target.deviceId, window())).chats,
    ).toEqual([]);
  });

  it("the database refuses a chat without its person", async () => {
    await expect(
      prisma.$executeRaw`INSERT INTO chat (id, account_id, device_id, type, phone) VALUES (gen_random_uuid()::text, ${target.accountId}, ${target.deviceId}, 'INSTAGRAM', '5511999')`,
    ).rejects.toThrow(/chat_identity_chk/);
  });
});
