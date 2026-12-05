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

  it("saves each one once, as a message, and tells only about the others' ones", async () => {
    expect(await sut.save(target, comment())).toBe(true);
    expect(await sut.save(target, comment())).toBe(false);
    // Ours, answering nothing that is here: not kept.
    expect(
      await sut.save(target, comment({ commentId: "c2", isOurs: true })),
    ).toBe(false);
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
      (await sut.list([target.deviceId], { kind: "MENTION", limit: 10 })).map(
        (one) => one.mediaId,
      ),
    ).toEqual(["p9"]);
    expect(
      (await sut.list([target.deviceId], { kind: "COMMENT", limit: 10 })).map(
        (one) => one.commentId,
      ),
    ).toEqual(["c1"]);
    expect(
      await sut.existsInternal(target.deviceId, "MENTION", "media:p9"),
    ).toBe(true);
    expect(await sut.existsInternal(target.deviceId, "COMMENT", "c1")).toBe(
      true,
    );
    expect(await sut.existsInternal(target.deviceId, "COMMENT", "c2")).toBe(
      false,
    );
    expect(await sut.findPermalinkInternal(target.deviceId, "p1")).toBe(
      "https://www.instagram.com/p/x/",
    );
    expect(await sut.findPermalinkInternal(target.deviceId, "p9")).toBeNull();
    // No table of their own: each is a row of `message`, and its id.
    const rows = await prisma.message.findMany({
      where: { device_id: target.deviceId },
      orderBy: { occurred_at: "asc" },
    });
    expect(
      rows.map((row) => [row.content_type, row.wa_message_id, row.sender_jid]),
    ).toEqual([
      ["comment", "comment:c1", "a1"],
      ["mention", "mention:media:p9", "a1"],
    ]);
    expect(listed.map((one) => one.id).sort()).toEqual(
      rows.map((row) => row.id).sort(),
    );
    expect(await eventTypes(target.deviceId)).toEqual([
      "interaction.received",
      "interaction.received",
    ]);
  });

  it("a text that looks like the kind of another is never listed as it", async () => {
    await sut.save(target, comment({ text: 'olha: "kind":"MENTION"' }));
    expect(
      await sut.list([target.deviceId], { kind: "MENTION", limit: 10 }),
    ).toEqual([]);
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

  describe("answers", () => {
    const NOW = new Date("2026-12-03T12:00:00.000Z");
    const answered = async () => {
      await sut.save(target, comment());
      const [interaction] = await sut.list([target.deviceId], { limit: 1 });
      return interaction!;
    };
    const start = (
      interactionId: string,
      key: string,
      kind: "PUBLIC" | "PRIVATE" = "PRIVATE",
      on = target,
    ) =>
      sut.startReply(on, {
        deviceId: on.deviceId,
        interactionId,
        kind,
        idempotencyKey: key,
        requestHash: key,
        text: "obrigado",
        source: "dashboard",
        sentByUserId: null,
        now: NOW,
      });
    const row = (id: string) =>
      prisma.message.findUniqueOrThrow({ where: { id } });

    it("an answer is a PENDING message of ours that names what it answers, before Meta is asked", async () => {
      const interaction = await answered();
      const publicly = await start(interaction.id, "r-1", "PUBLIC");
      const privately = await start(interaction.id, "r-2", "PRIVATE");
      expect(publicly).toMatchObject({
        isNew: true,
        reply: {
          kind: "PUBLIC",
          status: "PENDING",
          text: "obrigado",
          source: "dashboard",
          requestHash: "r-1",
          interactionId: interaction.id,
        },
      });
      const stored = await row(publicly!.reply.id);
      expect(stored).toMatchObject({
        account_id: target.accountId,
        chat_id: interaction.chatId,
        type: "OUTBOUND",
        content_type: "comment",
        status: "PENDING",
        source: "dashboard",
        idempotency_key: "r-1",
        request_hash: "r-1",
        reply_to_message_id: interaction.id,
        wa_message_id: null,
        outgoing: null,
        has_media: false,
        occurred_at: NOW,
      });
      // In the chat it shows as a comment of the account on that post.
      expect(JSON.parse(stored.content)).toEqual({
        text: "obrigado",
        instagram: {
          post: {
            interactionId: interaction.id,
            kind: "COMMENT",
            mediaId: "p1",
            permalink: "https://www.instagram.com/p/x/",
            username: target.username,
          },
        },
      });
      expect(await row(privately!.reply.id)).toMatchObject({
        content_type: "text",
        content: JSON.stringify({ text: "obrigado" }),
        status: "PENDING",
        reply_to_message_id: interaction.id,
      });
      // Neither waits for an answer, nor counts as unread.
      expect(
        await prisma.chat.findUniqueOrThrow({
          where: { id: interaction.chatId! },
        }),
      ).toMatchObject({ unread_count: 1 });
    });

    it("one private answer may be live; a failed one frees it; keys are kept", async () => {
      const interaction = await answered();
      const first = await start(interaction.id, "r-1");
      expect(first?.isNew).toBe(true);
      expect(await start(interaction.id, "r-1")).toMatchObject({
        isNew: false,
        reply: { id: first!.reply.id },
      });
      await expect(start(interaction.id, "r-2")).rejects.toMatchObject({
        code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
      });
      await sut.failReply(
        target.deviceId,
        first!.reply.id,
        "rate_limited",
        NOW,
      );
      expect(await row(first!.reply.id)).toMatchObject({
        status: "FAILED",
        failed_at: NOW,
        error_reason: "rate_limited",
      });
      expect((await start(interaction.id, "r-3"))?.isNew).toBe(true);
      // One that is still on its way holds its place: never twice.
      await expect(start(interaction.id, "r-5")).rejects.toMatchObject({
        code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
      });
      // In public there is no such limit.
      const publicReply = await start(interaction.id, "r-4", "PUBLIC");
      await sut.completeReply(
        target,
        publicReply!.reply.id,
        { kind: "PUBLIC", commentId: "c-ours" },
        NOW,
      );
      expect(await row(publicReply!.reply.id)).toMatchObject({
        status: "SERVER_ACK",
        wa_message_id: "comment:c-ours",
      });
      expect(await sut.isOurReplyInternal(target.deviceId, "c-ours")).toBe(
        true,
      );
      expect(await sut.isOurReplyInternal(target.deviceId, "c1")).toBe(false);
      expect(
        (await sut.findReplyByKey(target.deviceId, "r-4"))?.interactionId,
      ).toBe(interaction.id);
      expect(await sut.findReplyByKey(target.deviceId, "nope")).toBeNull();
      expect(
        (await sut.find(target.deviceId, interaction.id))
          ?.toJSON(new Date())
          .replies.map(({ kind, status }) => [kind, status]),
      ).toEqual([
        ["PRIVATE", "FAILED"],
        ["PRIVATE", "PENDING"],
        ["PUBLIC", "SERVER_ACK"],
      ]);
    });

    it("the same private answer, asked at once, is saved once", async () => {
      const interaction = await answered();
      const results = await Promise.allSettled(
        ["k-1", "k-2", "k-3", "k-4"].map((key) => start(interaction.id, key)),
      );
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        await prisma.message.count({
          where: { reply_to_message_id: interaction.id, type: "OUTBOUND" },
        }),
      ).toBe(1);
    });

    it("a failure that comes late changes nothing that Meta took, and one that is settled is not completed twice", async () => {
      const interaction = await answered();
      const reply = await start(interaction.id, "r-1", "PUBLIC");
      await sut.completeReply(
        target,
        reply!.reply.id,
        { kind: "PUBLIC", commentId: "c-ours" },
        NOW,
      );
      await sut.failReply(target.deviceId, reply!.reply.id, "late", NOW);
      expect(await row(reply!.reply.id)).toMatchObject({
        status: "SERVER_ACK",
        error_reason: null,
      });
    });

    it("a key of another send answers nothing", async () => {
      const interaction = await answered();
      await prisma.message.create({
        data: {
          account_id: target.accountId,
          device_id: target.deviceId,
          chat_id: interaction.chatId!,
          type: "OUTBOUND",
          content_type: "text",
          content: JSON.stringify({ text: "um envio" }),
          outgoing: JSON.stringify({ kind: "text", text: "um envio" }),
          idempotency_key: "send-1",
          request_hash: "h",
          status: "PENDING",
          occurred_at: NOW,
        },
      });
      expect(await sut.findReplyByKey(target.deviceId, "send-1")).toMatchObject(
        { interactionId: null },
      );
      expect(await start(interaction.id, "send-1")).toMatchObject({
        isNew: false,
        reply: { interactionId: null },
      });
      // Nor is it listed as an answer to the comment.
      expect(
        (await sut.find(target.deviceId, interaction.id))?.toJSON(new Date())
          .replies,
      ).toEqual([]);
    });

    it("never answers what is of another device, is no comment, or is gone", async () => {
      const interaction = await answered();
      const other = await seedInstagram();
      try {
        expect(await start(interaction.id, "k", "PUBLIC", other)).toBeNull();
        expect(
          await prisma.message.count({ where: { device_id: other.deviceId } }),
        ).toBe(0);
        // Nor does another device settle an answer of this one.
        const reply = await start(interaction.id, "r-1", "PUBLIC");
        await sut.failReply(other.deviceId, reply!.reply.id, "x", NOW);
        await sut.completeReply(
          other,
          reply!.reply.id,
          { kind: "PUBLIC", commentId: "theirs" },
          NOW,
        );
        expect(await row(reply!.reply.id)).toMatchObject({
          status: "PENDING",
          wa_message_id: null,
        });
      } finally {
        await other.remove();
      }
      // An answer is not something to answer.
      const reply = await sut.findReplyByKey(target.deviceId, "r-1");
      expect(await start(reply!.id, "k-2", "PUBLIC")).toBeNull();
      expect(await start("no-such-id", "k-3", "PUBLIC")).toBeNull();
      // Deleted in Pingo: it lost what it says, and cannot be answered.
      await prisma.message.update({
        where: { id: interaction.id },
        data: { deleted_at: NOW, deleted_scope: "ME" },
      });
      expect(await start(interaction.id, "k-4", "PUBLIC")).toBeNull();
      expect(await sut.find(target.deviceId, interaction.id)).toBeNull();
    });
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
            commentId: "c1",
            mediaId: "p1",
            permalink: "https://www.instagram.com/p/x/",
            username: "ana",
            productType: "FEED",
          },
        },
      });
      expect(chat!.last_message).toMatchObject({ contentType: "comment" });
      // The interaction is that message: one id for both.
      expect(interaction).toMatchObject({
        id: message!.id,
        chatId: chat!.id,
        messageId: message!.id,
      });
      expect(message).toMatchObject({ sender_jid: "a1", has_media: false });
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
    it("a comment whose author is the person of a chat goes to it, which learns the username", async () => {
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      await sut.save(target, comment({ authorId: "998877" }));
      const chats = await chatsOf();
      expect(chats.map(({ id }) => id)).toEqual([chatId]);
      expect(chats[0]).toMatchObject({ igsid: "998877", username: "ana" });
      // The comment puts the chat in the "Mídias" tab; only the direct
      // message waits for an answer.
      const [direct] = await messagesOf(chatId);
      expect(chats[0]).toMatchObject({
        has_post_messages: true,
        waiting_since: direct!.occurred_at,
      });
      expect(
        (await messagesOf(chatId)).map(({ content_type }) => content_type),
      ).toEqual(["text", "comment"]);
      expect(await interactionOf("c1")).toMatchObject({ chatId });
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
      expect(chats[0]).toMatchObject({ igsid: "998877", username: "ana" });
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

    const NOW = new Date("2026-12-03T12:00:00.000Z");
    const reply = async (
      interactionId: string,
      key: string,
      kind: "PUBLIC" | "PRIVATE",
      source: "dashboard" | "mcp" | "api" = "dashboard",
    ) => {
      const started = await sut.startReply(target, {
        deviceId: target.deviceId,
        interactionId,
        kind,
        idempotencyKey: key,
        requestHash: key,
        text: kind === "PUBLIC" ? "R$ 10" : "te chamei no direct",
        source,
        sentByUserId: null,
        now: new Date(),
      });
      return started!.reply.id;
    };

    it("a public answer waiting for a chat that a merge takes away lands in the chat that stays", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      const { chatId } = await inbox.saveMessage(target, instagramMessage());
      const replyId = await reply(answered.id, "r-1", "PUBLIC");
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
      const completed = sut.completeReply(
        target,
        replyId,
        { kind: "PUBLIC", commentId: "ours-1" },
        NOW,
      );
      await until(async () => (await waitingOnLocks()) > 0);
      release();
      await Promise.all([merge, completed]);

      expect((await chatsOf()).map(({ id }) => id)).toEqual([chatId]);
      expect(
        (await messagesOf(chatId)).map(({ wa_message_id }) => wa_message_id),
      ).toEqual(expect.arrayContaining(["comment:c1", "comment:ours-1"]));
      // The answer still names its comment, in the chat that stayed.
      expect(
        (await sut.find(target.deviceId, answered.id))?.toJSON(new Date()),
      ).toMatchObject({
        chatId,
        replies: [{ id: replyId, kind: "PUBLIC", status: "SERVER_ACK" }],
      });
    });

    it("our public answer is ours in the chat, once, whether its echo comes before or after", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      const first = await reply(answered.id, "r-1", "PUBLIC");
      await sut.completeReply(
        target,
        first,
        { kind: "PUBLIC", commentId: "ours-1" },
        NOW,
      );
      // Meta's echo of our own comment: already here, never a second message.
      expect(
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
        ),
      ).toBe(false);
      // The echo of an answer whose request is still on its way: kept as one
      // typed on the app, until Meta's answer says it was this one.
      const second = await reply(answered.id, "r-2", "PUBLIC", "mcp");
      expect(
        await sut.save(
          target,
          comment({
            commentId: "ours-2",
            parentId: "c1",
            username: target.username,
            text: "R$ 10",
            isOurs: true,
          }),
        ),
      ).toBe(true);
      await sut.completeReply(
        target,
        second,
        { kind: "PUBLIC", commentId: "ours-2" },
        NOW,
      );
      const messages = await prisma.message.findMany({
        where: { chat_id: answered.chatId! },
        orderBy: [{ created_at: "asc" }, { id: "asc" }],
      });
      expect(
        messages.map(({ id, type, content_type, source, wa_message_id }) => [
          id,
          type,
          content_type,
          source,
          wa_message_id,
        ]),
      ).toEqual([
        [answered.id, "INBOUND", "comment", null, "comment:c1"],
        [first, "OUTBOUND", "comment", "dashboard", "comment:ours-1"],
        [second, "OUTBOUND", "comment", "mcp", "comment:ours-2"],
      ]);
      // Ours raise nothing.
      expect(await eventTypes(target.deviceId)).toEqual([
        "interaction.received",
      ]);
    });

    it("an answer of ours typed on the app is our comment in the chat, and no interaction of its own", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      expect(
        await sut.save(
          target,
          comment({
            commentId: "app-1",
            parentId: "c1",
            username: target.username,
            text: "pelo app",
            isOurs: true,
          }),
        ),
      ).toBe(true);
      const [, ours] = await messagesOf(answered.chatId!);
      expect(ours).toMatchObject({
        type: "OUTBOUND",
        content_type: "comment",
        source: "phone",
        wa_message_id: "comment:app-1",
        reply_to_message_id: answered.id,
        idempotency_key: null,
      });
      // Not in the list of what came, nor among what Pingo answered.
      expect(
        (await sut.list([target.deviceId], { limit: 10 })).map(({ id }) => id),
      ).toEqual([answered.id]);
      expect((await interactionOf("c1")).replies).toEqual([]);
      expect(await sut.isOurReplyInternal(target.deviceId, "app-1")).toBe(true);
    });

    it("a private answer goes to the person's chat, which takes over the one of the comment", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      const replyId = await reply(answered.id, "r-1", "PRIVATE");
      // Its echo came first, to the chat of the person, not knowing who sent.
      await inbox.saveMessage(
        target,
        instagramMessage({ mid: "pm-1", peer: "777", isEcho: true }),
      );
      await sut.completeReply(
        target,
        replyId,
        { kind: "PRIVATE", mid: "pm-1", person: "777" },
        NOW,
      );
      const chats = await chatsOf();
      expect(chats).toEqual([
        expect.objectContaining({ igsid: "777", username: "ana" }),
      ]);
      expect(
        (await messagesOf(chats[0]!.id)).map(
          ({ id, content_type, wa_message_id, status, source }) => [
            id,
            content_type,
            wa_message_id,
            status,
            source,
          ],
        ),
      ).toEqual([
        [answered.id, "comment", "comment:c1", null, null],
        [replyId, "text", "pm-1", "DELIVERY_ACK", "dashboard"],
      ]);
      expect(await interactionOf("c1")).toMatchObject({
        chatId: chats[0]!.id,
        replies: [{ id: replyId, kind: "PRIVATE", status: "DELIVERY_ACK" }],
      });
      // A message left, in the person's chat: the event says so.
      // The echo, which came first, told of a message typed on the app; the
      // answer then tells that it was Pingo's.
      const sent = await prisma.device_event.findMany({
        where: { device_id: target.deviceId, type: "message.sent" },
        orderBy: { seq: "asc" },
      });
      expect(sent.map(({ payload }) => payload)).toMatchObject([
        { origin: "phone" },
        { messageId: replyId, chatId: chats[0]!.id, origin: "pingo" },
      ]);
    });

    it("a private answer without the person stays in the chat of the comment", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      const replyId = await reply(answered.id, "r-1", "PRIVATE", "api");
      await sut.completeReply(
        target,
        replyId,
        { kind: "PRIVATE", mid: "pm-2", person: null },
        NOW,
      );
      expect(
        (await messagesOf(answered.chatId!)).map(({ wa_message_id }) => [
          wa_message_id,
        ]),
      ).toEqual([["comment:c1"], ["pm-2"]]);
      expect(await chatsOf()).toHaveLength(1);
    });

    it("a private answer to somebody whose chat has another username moves alone", async () => {
      await sut.save(target, comment());
      const answered = await interactionOf("c1");
      const person = await inbox.saveMessage(
        target,
        instagramMessage({ peer: "777" }),
      );
      await inbox.saveProfile(target.deviceId, person.chatId, {
        name: "Bia",
        username: "bia",
      });
      const replyId = await reply(answered.id, "r-1", "PRIVATE");
      await sut.completeReply(
        target,
        replyId,
        { kind: "PRIVATE", mid: "pm-3", person: "777" },
        NOW,
      );
      // Two chats still: the comment stays where it was.
      expect(await chatsOf()).toHaveLength(2);
      expect(
        await prisma.message.findUniqueOrThrow({ where: { id: replyId } }),
      ).toMatchObject({ chat_id: person.chatId, wa_message_id: "pm-3" });
      expect(
        await prisma.message.findUniqueOrThrow({ where: { id: answered.id } }),
      ).toMatchObject({ chat_id: answered.chatId });
    });

    it("a comment or a mention by somebody Meta does not name is not kept", async () => {
      expect(
        await sut.save(
          target,
          comment({ kind: "MENTION", commentId: null, username: null }),
        ),
      ).toBe(false);
      expect(await sut.save(target, comment({ username: null }))).toBe(false);
      expect(await chatsOf()).toEqual([]);
      expect(await sut.list([target.deviceId], { limit: 10 })).toEqual([]);
      expect(
        await prisma.message.count({ where: { device_id: target.deviceId } }),
      ).toBe(0);
      expect(await eventTypes(target.deviceId)).toEqual([]);
      // The webhook asks Meta again when it is told again.
      expect(await sut.existsInternal(target.deviceId, "COMMENT", "c1")).toBe(
        false,
      );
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
