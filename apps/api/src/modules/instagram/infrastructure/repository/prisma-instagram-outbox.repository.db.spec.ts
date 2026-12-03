import { prisma } from "@core/database/prisma/prisma-client";
import type { EnqueueInstagramData } from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import {
  eventTypes,
  instagramMessage,
  seedInstagram,
} from "@modules/instagram/test/instagram.seed";
import { noTestDatabase } from "@test/database";
import { PrismaInstagramInboxRepository } from "./prisma-instagram-inbox.repository";
import { PrismaInstagramOutboxRepository } from "./prisma-instagram-outbox.repository";

describe.skipIf(noTestDatabase)("PrismaInstagramOutboxRepository", () => {
  const sut = new PrismaInstagramOutboxRepository();
  const inbox = new PrismaInstagramInboxRepository();
  let target: Awaited<ReturnType<typeof seedInstagram>>;
  let chatId: string;

  beforeEach(async () => {
    target = await seedInstagram();
    chatId = (await inbox.saveMessage(target, instagramMessage())).chatId;
  });
  afterEach(() => target.remove());

  const enqueue = (overrides: Partial<EnqueueInstagramData> = {}) =>
    sut.enqueue({
      accountId: target.accountId,
      deviceId: target.deviceId,
      chatId,
      idempotencyKey: "key-1",
      requestHash: "h",
      source: "api",
      sentByUserId: null,
      outgoing: { kind: "text", text: "olá" },
      contentType: "text",
      content: { text: "olá" },
      replyToMessageId: null,
      expiresAt: new Date(Date.now() + 3600_000),
      now: new Date(),
      ...overrides,
    });
  const claim = () =>
    sut.claimNext(chatId, new Date(), new Date(Date.now() + 60_000));

  it("a message is in its chat at once, and its key is never used twice", async () => {
    const first = await enqueue();
    const again = await enqueue();
    expect(first.isNew).toBe(true);
    expect(again).toMatchObject({
      isNew: false,
      message: { id: first.message.id },
    });
    expect(
      await prisma.message.findUniqueOrThrow({
        where: { id: first.message.id },
      }),
    ).toMatchObject({
      type: "OUTBOUND",
      status: "PENDING",
      raw: JSON.stringify({ kind: "text", text: "olá" }),
    });
    expect(
      await sut.findById(target.accountId, first.message.id),
    ).not.toBeNull();
    expect(await sut.findById("another-account", first.message.id)).toBeNull();
  });

  it("an image sent from an upload has a file, linked to the upload", async () => {
    const { message } = await enqueue({
      outgoing: {
        kind: "file",
        type: "image",
        source: { url: "https://bucket.example/uploads/a.png" },
      },
      contentType: "image",
      content: { media: {} },
      mediaUploadId: "upload-1",
    });
    expect(
      await prisma.message.findUniqueOrThrow({ where: { id: message.id } }),
    ).toMatchObject({ has_media: true });
    expect(
      await prisma.message_media.findUniqueOrThrow({
        where: { message_id: message.id },
      }),
    ).toMatchObject({ upload_id: "upload-1", status: "PENDING" });
  });

  it("a chat sends one at a time, in order, to its person", async () => {
    const first = await enqueue();
    await enqueue({ idempotencyKey: "key-2" });
    const claimed = await claim();
    expect(claimed).toMatchObject({
      id: first.message.id,
      to: "998877",
      outgoing: { kind: "text", text: "olá" },
    });
    expect(await claim()).toBeNull();
    await sut.complete(claimed!, "out-1");
    expect((await claim())?.id).not.toBe(first.message.id);
    expect(await eventTypes(target.deviceId)).toEqual([
      "message.received",
      "message.sent:pingo",
    ]);
  });

  it("a failure of Meta's window closes it here too", async () => {
    await enqueue();
    const claimed = await claim();
    await sut.fail(
      claimed!,
      { code: 10, reason: "reply_window_closed", details: null },
      new Date(),
    );
    const chat = await prisma.chat.findUniqueOrThrow({ where: { id: chatId } });
    expect(chat.close_window_at!.getTime()).toBeLessThanOrEqual(Date.now());
    expect(
      (await sut.findById(target.accountId, claimed!.id))?.error,
    ).toMatchObject({
      reason: "reply_window_closed",
      action: null,
    });
  });

  it("a crash in the middle leaves it uncertain, and what waited too long fails", async () => {
    await enqueue({ expiresAt: new Date(Date.now() + 1000) });
    const claimed = await sut.claimNext(
      chatId,
      new Date(),
      new Date(Date.now() - 1),
    );
    await sut.settleStale(new Date());
    expect((await sut.findById(target.accountId, claimed!.id))?.status).toBe(
      "UNCERTAIN",
    );
    const late = await enqueue({
      idempotencyKey: "key-3",
      expiresAt: new Date(Date.now() - 1),
    });
    await sut.settleStale(new Date());
    expect(
      (await sut.findById(target.accountId, late.message.id))?.status,
    ).toBe("FAILED");
  });

  describe("a reaction", () => {
    const enqueueReaction = (react = true, idempotencyKey = "react-1") =>
      sut.enqueueReaction({
        deviceId: target.deviceId,
        chatId,
        idempotencyKey,
        requestHash: "h",
        reaction: { kind: "reaction", mid: "m1", react },
        expiresAt: new Date(Date.now() + 3600_000),
        now: new Date(),
      });
    const ours = () =>
      prisma.message_reaction.findUnique({
        where: {
          chat_id_target_wa_message_id_reactor: {
            chat_id: chatId,
            target_wa_message_id: "m1",
            reactor: "me",
          },
        },
      });

    it("waits in the queue with no message, and its key is never used twice", async () => {
      const before = await prisma.message.count({ where: { chat_id: chatId } });
      const first = await enqueueReaction();
      const again = await enqueueReaction();
      expect(first).toMatchObject({
        isNew: true,
        message: { isReaction: true, status: "PENDING" },
      });
      expect(again).toMatchObject({
        isNew: false,
        message: { id: first.message.id },
      });
      expect(await prisma.message.count({ where: { chat_id: chatId } })).toBe(
        before,
      );
      expect(
        await prisma.instagram_outbox.findUniqueOrThrow({
          where: { id: first.message.id },
        }),
      ).toMatchObject({ message_id: null });
      expect(
        await sut.findById(target.accountId, first.message.id),
      ).toMatchObject({ isReaction: true });
      expect(
        await sut.findById("another-account", first.message.id),
      ).toBeNull();
    });

    it("once Meta takes it, its target shows ❤ as ours; taking it back empties it", async () => {
      await enqueueReaction();
      const claimed = await claim();
      expect(claimed).toMatchObject({
        to: "998877",
        outgoing: { kind: "reaction", mid: "m1", react: true },
      });
      expect(await ours()).toBeNull();
      await sut.complete(claimed!, null);
      expect(await ours()).toMatchObject({ emoji: "❤️", from_me: true });
      expect((await sut.findById(target.accountId, claimed!.id))?.status).toBe(
        "SERVER_ACK",
      );
      expect(await eventTypes(target.deviceId)).not.toContain(
        "message.sent:pingo",
      );

      await enqueueReaction(false, "react-2");
      await sut.complete((await claim())!, null);
      expect(await ours()).toMatchObject({ emoji: "" });
    });

    it("one already settled writes nothing on its target", async () => {
      await enqueueReaction();
      const claimed = await claim();
      await sut.complete(claimed!, null);
      // The person's ❤ was taken back meanwhile, by a later send.
      await prisma.message_reaction.update({
        where: {
          chat_id_target_wa_message_id_reactor: {
            chat_id: chatId,
            target_wa_message_id: "m1",
            reactor: "me",
          },
        },
        data: { emoji: "" },
      });
      await sut.complete(claimed!, null);
      expect(await ours()).toMatchObject({ emoji: "" });

      await enqueueReaction(true, "react-2");
      const failed = await claim();
      await sut.fail(
        failed!,
        { code: 100, reason: "invalid_request", details: null },
        new Date(),
      );
      await sut.complete(failed!, null);
      expect(await ours()).toMatchObject({ emoji: "" });
    });

    it("a refusal is kept on the queue, as no message has it", async () => {
      await enqueueReaction();
      const claimed = await claim();
      await sut.fail(
        claimed!,
        { code: 100, reason: "invalid_request", details: "no" },
        new Date(),
      );
      expect(await sut.findById(target.accountId, claimed!.id)).toMatchObject({
        isReaction: true,
        status: "FAILED",
        error: { code: 100, reason: "invalid_request" },
      });
      expect(await ours()).toBeNull();
    });

    it("the database refuses a row with both a message and a reaction, or neither", async () => {
      const { message } = await enqueue();
      await expect(
        prisma.instagram_outbox.update({
          where: { id: message.id },
          data: { reaction: "{}" },
        }),
      ).rejects.toThrow();
      const reaction = await enqueueReaction();
      await expect(
        prisma.instagram_outbox.update({
          where: { id: reaction.message.id },
          data: { reaction: null },
        }),
      ).rejects.toThrow();
    });
  });

  it("lists the chats that wait, and purges only what is over", async () => {
    await enqueue({ now: new Date(Date.now() - 60_000) });
    expect(await sut.listOverdue(new Date(), 10)).toEqual([chatId]);
    expect(await sut.purge(new Date(Date.now() + 1000))).toBe(0);
  });
});
