import { prisma } from "@core/database/prisma/prisma-client";
import { PrismaRepliesRepository } from "@modules/replies/infrastructure/repository/prisma-replies.repository";
import {
  eventTypes,
  instagramMessage,
  seedInstagram,
} from "@modules/instagram/test/instagram.seed";
import type { SaveInteractionData } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import { ErrorCodes } from "@shared/error/error-codes";
import { noTestDatabase } from "@test/database";
import { PrismaInstagramInboxRepository } from "./prisma-instagram-inbox.repository";
import { PrismaInstagramInteractionsRepository } from "./prisma-instagram-interactions.repository";
import { adoptUsernameChat } from "./instagram-chat.transaction";

/** Backends of this database that wait for a row lock. */
const waitingOnLocks = async (): Promise<number> => {
  const [row] = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock'`;
  return row?.n ?? 0;
};

const until = async (done: () => Promise<boolean>): Promise<void> => {
  for (let tries = 0; tries < 200; tries++) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("timed out");
};

describe.skipIf(noTestDatabase)("PrismaInstagramInteractionsRepository", () => {
  const sut = new PrismaInstagramInteractionsRepository();
  let target: Awaited<ReturnType<typeof seedInstagram>>;

  beforeEach(async () => {
    target = await seedInstagram();
  });
  afterEach(() => target.remove());

  const comment = (
    overrides: Partial<SaveInteractionData> = {},
  ): SaveInteractionData => ({
    kind: "COMMENT",
    commentId: "c1",
    mediaId: "p1",
    parentId: null,
    authorId: "a1",
    username: "ana",
    text: "quanto custa?",
    permalink: "https://www.instagram.com/p/x/",
    productType: "FEED",
    isOurs: false,
    occurredAt: new Date(),
    ...overrides,
  });

  it("saves each one once, tells only about the others' ones", async () => {
    expect(await sut.save(target, comment())).toBe(true);
    expect(await sut.save(target, comment())).toBe(false);
    await sut.save(target, comment({ commentId: "c2", isOurs: true }));
    await sut.save(
      target,
      comment({
        kind: "MENTION",
        commentId: null,
        mediaId: "p9",
        permalink: null,
      }),
    );
    const listed = await sut.list([target.deviceId], { limit: 10 });
    expect(listed.map((one) => one.kind).sort()).toEqual([
      "COMMENT",
      "MENTION",
    ]);
    expect(
      await sut.existsInternal(target.deviceId, "MENTION", "media:p9"),
    ).toBe(true);
    expect(await sut.findPermalinkInternal(target.deviceId, "p1")).toBe(
      "https://www.instagram.com/p/x/",
    );
    expect(await eventTypes(target.deviceId)).toEqual([
      "interaction.received",
      "interaction.received",
    ]);
  });

  it("pages newest first, and filters by kind", async () => {
    for (let minute = 1; minute <= 3; minute++) {
      await sut.save(
        target,
        comment({
          commentId: `c${minute}`,
          occurredAt: new Date(Date.UTC(2026, 11, 1, 0, minute)),
        }),
      );
    }
    const [newest, middle] = await sut.list([target.deviceId], { limit: 2 });
    const older = await sut.list([target.deviceId], {
      before: { occurredAt: middle!.occurredAt, id: middle!.id },
      limit: 10,
    });
    expect(newest!.commentId).toBe("c3");
    expect(older.map((one) => one.commentId)).toEqual(["c1"]);
    expect(
      await sut.list([target.deviceId], { kind: "MENTION", limit: 10 }),
    ).toEqual([]);
  });

  it("one private answer may be live; a failed one frees it; keys are kept", async () => {
    await sut.save(target, comment());
    const [interaction] = await sut.list([target.deviceId], { limit: 1 });
    const start = (key: string, kind: "PUBLIC" | "PRIVATE" = "PRIVATE") =>
      sut.startReply({
        deviceId: target.deviceId,
        interactionId: interaction!.id,
        kind,
        idempotencyKey: key,
        requestHash: key,
        text: "obrigado",
        source: "dashboard",
        sentByUserId: null,
      });
    const first = await start("r-1");
    expect(first.isNew).toBe(true);
    expect((await start("r-1")).isNew).toBe(false);
    await expect(start("r-2")).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
    });
    await sut.finishReply(first.reply.id, {
      status: "FAILED",
      externalId: null,
      errorReason: "rate_limited",
    });
    expect((await start("r-3")).isNew).toBe(true);
    const publicReply = await start("r-4", "PUBLIC");
    await sut.finishReply(publicReply.reply.id, {
      status: "SERVER_ACK",
      externalId: "c-ours",
      errorReason: null,
    });
    expect(await sut.isOurReplyInternal(target.deviceId, "c-ours")).toBe(true);
    expect(
      (await sut.findReplyByKey(target.deviceId, "r-4"))?.interactionId,
    ).toBe(interaction!.id);
    expect(
      (await sut.find(target.deviceId, interaction!.id))?.toJSON(new Date())
        .replies,
    ).toHaveLength(3);

    // "r-3" is still SENDING: only one older than the cut becomes UNCERTAIN.
    expect(
      await sut.settleStaleRepliesInternal(new Date(Date.now() - 60_000)),
    ).toBe(0);
    expect(
      await sut.settleStaleRepliesInternal(new Date(Date.now() + 1000)),
    ).toBe(1);
    expect((await sut.findReplyByKey(target.deviceId, "r-3"))?.status).toBe(
      "UNCERTAIN",
    );
    // An uncertain private answer still holds its place: never twice.
    await expect(start("r-5")).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
    });
  });

  it("an answer cannot belong to another device than what it answers", async () => {
    await sut.save(target, comment());
    const [interaction] = await sut.list([target.deviceId], { limit: 1 });
    const other = await seedInstagram();
    try {
      await expect(
        sut.startReply({
          deviceId: other.deviceId,
          interactionId: interaction!.id,
          kind: "PUBLIC",
          idempotencyKey: "k",
          requestHash: "h",
          text: "x",
          source: "api",
          sentByUserId: null,
        }),
      ).rejects.toBeDefined();
    } finally {
      await other.remove();
    }
  });

  it("hides", async () => {
    await sut.save(target, comment());
    const [interaction] = await sut.list([target.deviceId], { limit: 1 });
    await sut.setHidden(target.deviceId, interaction!.id, true);
    expect(
      (await sut.find(target.deviceId, interaction!.id))?.toJSON(new Date())
        .isHidden,
    ).toBe(true);
  });

  describe("in the chats", () => {
    const inbox = new PrismaInstagramInboxRepository();
    const chatsOf = () =>
      prisma.chat.findMany({
        where: { device_id: target.deviceId },
        orderBy: { created_at: "asc" },
      });
    const messagesOf = (chatId: string) =>
      prisma.message.findMany({
        where: { chat_id: chatId },
        orderBy: { occurred_at: "asc" },
      });
    const interactionOf = async (commentId: string) => {
      const all = await sut.list([target.deviceId], { limit: 50 });
      return all.find((one) => one.commentId === commentId)!.toJSON(new Date());
    };

    it("a comment of somebody with no chat makes one by username: unread, newest, no window, no wait", async () => {
      const at = new Date(Date.now() - 60_000);
      await sut.save(target, comment({ occurredAt: at }));
      const [chat] = await chatsOf();
      expect(chat).toMatchObject({
        type: "INSTAGRAM",
        igsid: null,
        username: "ana",
        unread_count: 1,
        last_message_at: at,
        last_inbound_at: null,
        close_window_at: null,
      });
      const [message] = await messagesOf(chat!.id);
      expect(message).toMatchObject({
        type: "INBOUND",
        content_type: "comment",
        wa_message_id: "comment:c1",
      });
      const interaction = await interactionOf("c1");
      expect(JSON.parse(message!.content)).toEqual({
        text: "quanto custa?",
        instagram: {
          post: {
            interactionId: interaction.id,
            kind: "COMMENT",
            mediaId: "p1",
            permalink: "https://www.instagram.com/p/x/",
            username: "ana",
            productType: "FEED",
          },
        },
      });
      expect(chat!.last_message).toMatchObject({ contentType: "comment" });
      expect(interaction).toMatchObject({
        chatId: chat!.id,
        messageId: message!.id,
      });
      const [event] = await prisma.device_event.findMany({
        where: { device_id: target.deviceId },
      });
      expect(event?.payload).toEqual({
        interactionId: interaction.id,
        kind: "COMMENT",
        mediaId: "p1",
        chatId: chat!.id,
        messageId: message!.id,
      });

      // A second comment of the same person, in other letters, joins it.
      await sut.save(target, comment({ commentId: "c2", username: "ANA" }));
      expect(await chatsOf()).toHaveLength(1);
      expect(await messagesOf(chat!.id)).toHaveLength(2);
    });

    it("a comment goes to the chat of the direct messages that has the username, and never waits", async () => {
      const replies = new PrismaRepliesRepository();
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      await inbox.saveProfile(target.deviceId, chatId, {
        name: "Ana",
        username: "ana",
      });
      const before = await prisma.chat.findUniqueOrThrow({
        where: { id: chatId },
      });
      await sut.save(
        target,
        comment({ occurredAt: new Date(Date.now() + 1000) }),
      );
      expect(await chatsOf()).toHaveLength(1);
      const after = await prisma.chat.findUniqueOrThrow({
        where: { id: chatId },
      });
      expect(after.unread_count).toBe(2);
      expect(after.close_window_at).toEqual(before.close_window_at);
      expect(after.last_inbound_at).toEqual(before.last_inbound_at);
      const waiting = await replies.listWaiting(target.deviceId, {
        type: "INSTAGRAM",
        since: new Date(Date.now() - 3600_000),
        now: new Date(),
        allowedRecipients: [],
        limit: 10,
        messagesPerChat: 15,
        reserveUntil: null,
      });
      const [direct] = await messagesOf(chatId);
      expect(waiting.chats.map(({ newMessageIds }) => newMessageIds)).toEqual([
        [direct!.id],
      ]);
    });

    it("the chat of the direct messages takes over the one of the username once it learns it", async () => {
      await sut.save(target, comment());
      const [byUsername] = await chatsOf();
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      await inbox.saveProfile(target.deviceId, chatId, {
        name: "Ana",
        username: "ana",
      });
      const chats = await chatsOf();
      expect(chats.map(({ id }) => id)).toEqual([chatId]);
      expect(chats[0]).toMatchObject({ unread_count: 2, username: "ana" });
      expect(
        (await messagesOf(chatId)).map(({ content_type }) => content_type),
      ).toEqual(["comment", "text"]);
      expect(await interactionOf("c1")).toMatchObject({ chatId });
      expect(byUsername!.id).not.toBe(chatId);
      // A new comment now goes there too.
      await sut.save(target, comment({ commentId: "c9" }));
      expect(await chatsOf()).toHaveLength(1);
    });

    // Meta gives a comment's author the same id as the person's direct
    // messages (seen in a real test): the chat of the direct messages, which
    // Meta's profile never named, is theirs.
    const contactOf = async (chatId: string) => {
      const chat = await prisma.chat.findUniqueOrThrow({
        where: { id: chatId },
      });
      return prisma.contact.findUniqueOrThrow({
        where: { id: chat.contact_id! },
      });
    };

    it("a comment whose author is the person of a chat goes to it, which learns the username", async () => {
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      await sut.save(target, comment({ authorId: "998877" }));
      const chats = await chatsOf();
      expect(chats.map(({ id }) => id)).toEqual([chatId]);
      expect(chats[0]).toMatchObject({ igsid: "998877", username: "ana" });
      expect(
        (await messagesOf(chatId)).map(({ content_type }) => content_type),
      ).toEqual(["text", "comment"]);
      expect(await interactionOf("c1")).toMatchObject({ chatId });
      expect(await contactOf(chatId)).toMatchObject({
        igsid: "998877",
        username: "ana",
      });
    });

    it("a comment by the person's id joins the chat of their earlier comments into the one of their direct messages", async () => {
      // Before: the comment went by username alone, to a chat of its own.
      await sut.save(target, comment());
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      expect(await chatsOf()).toHaveLength(2);
      await sut.save(target, comment({ commentId: "c2", authorId: "998877" }));
      const chats = await chatsOf();
      expect(chats.map(({ id }) => id)).toEqual([chatId]);
      expect(
        (await messagesOf(chatId)).map(({ wa_message_id }) => wa_message_id),
      ).toEqual(["comment:c1", "m1", "comment:c2"]);
      expect(await contactOf(chatId)).toMatchObject({ username: "ana" });
      expect(
        await prisma.contact.count({ where: { device_id: target.deviceId } }),
      ).toBe(1);
    });

    it("a direct message after a comment by the same id joins its chat, with no profile to ask", async () => {
      await sut.save(target, comment({ authorId: "998877" }));
      const [byUsername] = await chatsOf();
      const saved = await inbox.saveMessage(target, instagramMessage());
      expect(saved.needsProfile).toBe(false);
      const chats = await chatsOf();
      expect(chats.map(({ id }) => id)).toEqual([saved.chatId]);
      expect(saved.chatId).not.toBe(byUsername!.id);
      expect(chats[0]).toMatchObject({ igsid: "998877", username: "ana" });
      expect(await interactionOf("c1")).toMatchObject({ chatId: saved.chatId });
      expect(await contactOf(saved.chatId)).toMatchObject({ username: "ana" });
    });

    it("a comment by another id stays apart from the chat of direct messages", async () => {
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      await sut.save(target, comment({ authorId: "a1" }));
      expect(await chatsOf()).toHaveLength(2);
      expect(
        await prisma.chat.findUniqueOrThrow({ where: { id: chatId } }),
      ).toMatchObject({ username: null });
      // Nor does a later direct message take that username.
      expect(
        (await inbox.saveMessage(target, instagramMessage({ mid: "m2" })))
          .needsProfile,
      ).toBe(true);
    });

    it("a live username chat merged into a deleted chat of direct messages leaves it live", async () => {
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      await prisma.chat.update({
        where: { id: chatId },
        data: { deleted_at: new Date() },
      });
      await sut.save(target, comment());
      // The moved messages are an UPDATE, which brings no chat back.
      await inbox.saveProfile(target.deviceId, chatId, {
        name: "Ana",
        username: "ana",
      });
      const chats = await chatsOf();
      expect(chats.map(({ id }) => id)).toEqual([chatId]);
      expect(chats[0]).toMatchObject({ deleted_at: null });
    });

    it("a chat of direct messages that already has a name takes over the username chat once it learns the username", async () => {
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      await inbox.saveProfile(target.deviceId, chatId, {
        name: "Ana",
        username: null,
      });
      await sut.save(target, comment());
      expect(await chatsOf()).toHaveLength(2);
      // Still no username: the next message asks Meta again, which answers.
      const next = await inbox.saveMessage(
        target,
        instagramMessage({ mid: "m-2" }),
      );
      expect(next.needsProfile).toBe(true);
      await inbox.saveProfile(target.deviceId, chatId, {
        name: "Ana",
        username: "ana",
      });
      const chats = await chatsOf();
      expect(chats.map(({ id }) => id)).toEqual([chatId]);
      expect(chats[0]).toMatchObject({ name: "Ana", username: "ana" });
      expect(
        (await messagesOf(chatId)).map(({ content_type }) => content_type),
      ).toEqual(["text", "comment", "text"]);
    });

    it("a public answer waiting for a chat that a merge takes away lands in the chat that stays", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let holding!: () => void;
      const held = new Promise<void>((resolve) => {
        holding = resolve;
      });
      // The merge holds both chats until it commits, deleting the old one.
      const merge = prisma.$transaction(
        async (tx) => {
          await adoptUsernameChat(tx, target.deviceId, chatId, "ana");
          holding();
          await gate;
        },
        { timeout: 20_000 },
      );
      await held;
      const reply = inbox.savePublicReply(target, {
        interactionId: answered.id,
        commentId: "ours-1",
        text: "R$ 10",
        source: "dashboard",
        sentByUserId: null,
        occurredAt: new Date(),
      });
      await until(async () => (await waitingOnLocks()) > 0);
      release();
      await Promise.all([merge, reply]);

      expect((await chatsOf()).map(({ id }) => id)).toEqual([chatId]);
      expect(
        (await messagesOf(chatId)).map(({ wa_message_id }) => wa_message_id),
      ).toEqual(expect.arrayContaining(["comment:c1", "comment:ours-1"]));
    });

    it("our public answer is ours in the chat, once, whether its echo comes before or after", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      await inbox.savePublicReply(target, {
        interactionId: answered.id,
        commentId: "ours-1",
        text: "R$ 10",
        source: "dashboard",
        sentByUserId: null,
        occurredAt: new Date(),
      });
      // Meta's echo of our own comment: linked, never a second message.
      await sut.save(
        target,
        comment({
          commentId: "ours-1",
          parentId: "c1",
          authorId: target.instagramId,
          username: target.username,
          text: "R$ 10",
          isOurs: true,
        }),
      );
      // The echo of an answer whose request is still on its way.
      await sut.save(
        target,
        comment({
          commentId: "ours-2",
          parentId: "c1",
          username: target.username,
          text: "pix",
          isOurs: true,
        }),
      );
      await inbox.savePublicReply(target, {
        interactionId: answered.id,
        commentId: "ours-2",
        text: "pix",
        source: "mcp",
        sentByUserId: null,
        occurredAt: new Date(),
      });
      const messages = await messagesOf(answered.chatId!);
      expect(
        messages.map(({ type, content_type, source, wa_message_id }) => [
          type,
          content_type,
          source,
          wa_message_id,
        ]),
      ).toEqual([
        ["INBOUND", "comment", null, "comment:c1"],
        ["OUTBOUND", "comment", "dashboard", "comment:ours-1"],
        ["OUTBOUND", "comment", "mcp", "comment:ours-2"],
      ]);
      // Ours raise nothing.
      expect(await eventTypes(target.deviceId)).toEqual([
        "interaction.received",
      ]);
    });

    it("a private answer goes to the person's chat, which takes over the one of the comment", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      await inbox.saveSentMessage(target, {
        person: "777",
        interactionId: answered.id,
        username: "ana",
        mid: "pm-1",
        text: "te chamei no direct",
        source: "dashboard",
        sentByUserId: null,
        occurredAt: new Date(),
      });
      const chats = await chatsOf();
      expect(chats).toEqual([
        expect.objectContaining({ igsid: "777", username: "ana" }),
      ]);
      expect(
        (await messagesOf(chats[0]!.id)).map(
          ({ content_type }) => content_type,
        ),
      ).toEqual(["comment", "text"]);
      expect(await interactionOf("c1")).toMatchObject({ chatId: chats[0]!.id });
    });

    it("a private answer without the person goes to the chat of the comment", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      await inbox.saveSentMessage(target, {
        person: null,
        interactionId: answered.id,
        username: "ana",
        mid: "pm-2",
        text: "oi",
        source: "api",
        sentByUserId: null,
        occurredAt: new Date(),
      });
      expect(await messagesOf(answered.chatId!)).toHaveLength(2);
    });

    it("a mention by somebody Meta does not name is kept, in no chat", async () => {
      await sut.save(
        target,
        comment({ kind: "MENTION", commentId: null, username: null }),
      );
      expect(await chatsOf()).toEqual([]);
      const [mention] = await sut.list([target.deviceId], { limit: 1 });
      expect(mention!.toJSON(new Date())).toMatchObject({
        chatId: null,
        messageId: null,
      });
    });

    it("finds several by id, only of the device", async () => {
      await sut.save(target, comment());
      const [one] = await sut.list([target.deviceId], { limit: 1 });
      expect(
        (await sut.findMany(target.deviceId, [one!.id, "nope"])).map(
          ({ id }) => id,
        ),
      ).toEqual([one!.id]);
      const other = await seedInstagram();
      try {
        expect(await sut.findMany(other.deviceId, [one!.id])).toEqual([]);
      } finally {
        await other.remove();
      }
    });
  });
});
