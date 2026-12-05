import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { shownReaction } from "@core/database/save-message-reaction";
import type { InstagramOutgoing } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { BeginInstagramSend } from "@modules/instagram/domain/repository/instagram-sends-repository.interface";
import {
  eventTypes,
  instagramMessage,
  seedInstagram,
} from "@modules/instagram/test/instagram.seed";
import { ErrorCodes } from "@shared/error/error-codes";
import { noTestDatabase } from "@test/database";
import { PrismaInstagramInboxRepository } from "./prisma-instagram-inbox.repository";
import { PrismaInstagramSendsRepository } from "./prisma-instagram-sends.repository";

const TEXT: InstagramOutgoing = { kind: "text", text: "olá" };
const NOW = new Date("2026-01-01T12:00:00.000Z");

describe.skipIf(noTestDatabase)("PrismaInstagramSendsRepository", () => {
  const sut = new PrismaInstagramSendsRepository();
  const inbox = new PrismaInstagramInboxRepository();
  let target: Awaited<ReturnType<typeof seedInstagram>>;
  let chatId: string;

  beforeEach(async () => {
    target = await seedInstagram();
    chatId = (await inbox.saveMessage(target, instagramMessage())).chatId;
  });
  afterEach(() => target.remove());

  const begin = (overrides: Partial<BeginInstagramSend> = {}) =>
    sut.begin({
      accountId: target.accountId,
      deviceId: target.deviceId,
      chatId,
      idempotencyKey: "key-1",
      requestHash: "h",
      source: "api",
      sentByUserId: null,
      outgoing: TEXT,
      contentType: "text",
      content: { text: "olá" },
      media: null,
      replyToMessageId: null,
      now: new Date(),
      ...overrides,
    });
  const sendOf = (id: string, outgoing: InstagramOutgoing = TEXT) => ({
    id,
    deviceId: target.deviceId,
    outgoing,
  });
  const stored = (id: string) =>
    prisma.message.findUniqueOrThrow({ where: { id } });
  const chat = () => prisma.chat.findUniqueOrThrow({ where: { id: chatId } });
  const payloadsOf = async (type: string) =>
    (
      await prisma.device_event.findMany({
        where: { device_id: target.deviceId, type },
        orderBy: { seq: "asc" },
      })
    ).map(({ payload }) => payload);

  it("a message is in its chat at once, and its key is never used twice", async () => {
    const first = await begin({ now: NOW });
    const again = await begin({ requestHash: "other" });
    expect(first).toMatchObject({
      isNew: true,
      to: "998877",
      message: { status: "PENDING", isReaction: false, error: null },
    });
    expect(again).toMatchObject({
      isNew: false,
      to: null,
      message: { id: first.message.id, requestHash: "h" },
    });
    expect(await stored(first.message.id)).toMatchObject({
      chat_id: chatId,
      type: "OUTBOUND",
      content_type: "text",
      status: "PENDING",
      source: "api",
      content: JSON.stringify({ text: "olá" }),
      outgoing: JSON.stringify(TEXT),
      raw: null,
      wa_message_id: null,
      has_media: false,
      occurred_at: NOW,
    });
    expect(
      await prisma.message.count({
        where: { chat_id: chatId, type: "OUTBOUND" },
      }),
    ).toBe(1);
    expect(
      await sut.findById(target.accountId, first.message.id),
    ).not.toBeNull();
    expect(await sut.findById("another-account", first.message.id)).toBeNull();
    expect(
      await sut.findByIdempotencyKey(target.deviceId, "key-1"),
    ).toMatchObject({ id: first.message.id });
  });

  it("the same key, at the same time, is one message, and one request sends it", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => begin()));
    const created = results.filter(({ isNew }) => isNew);
    expect(created).toHaveLength(1);
    expect(created[0]?.to).toBe("998877");
    expect(new Set(results.map(({ message }) => message.id)).size).toBe(1);
    for (const result of results.filter(({ isNew }) => !isNew)) {
      expect(result.to).toBeNull();
    }
    expect(
      await prisma.message.count({
        where: { chat_id: chatId, type: "OUTBOUND" },
      }),
    ).toBe(1);
  });

  it("moves its chat up, and shows in its line", async () => {
    const later = new Date(Date.now() + 60_000);
    const { message } = await begin({ now: later });
    expect(await chat()).toMatchObject({
      last_message_at: later,
      last_message: { id: message.id, status: "PENDING" },
    });
  });

  it("refuses a chat that is not of this device, and saves nothing", async () => {
    const other = await seedInstagram();
    try {
      const theirs = (
        await inbox.saveMessage(other, instagramMessage({ mid: "m9" }))
      ).chatId;
      for (const id of [theirs, randomUUID()]) {
        await expect(begin({ chatId: id })).rejects.toMatchObject({
          code: ErrorCodes.CHAT_NOT_FOUND,
        });
      }
      expect(
        await prisma.message.count({
          where: { device_id: target.deviceId, type: "OUTBOUND" },
        }),
      ).toBe(0);
    } finally {
      await other.remove();
    }
  });

  it("an image sent from an upload has its copy as its file; one from a URL has none of ours", async () => {
    const image = {
      outgoing: {
        kind: "file" as const,
        type: "image" as const,
        source: { url: "https://bucket.example/uploads/a.png" },
      },
      contentType: "image" as const,
      content: { media: {} },
    };
    const file = {
      key: `media/${target.accountId}/${target.deviceId}/${randomUUID()}`,
      mimeType: "image/png",
      sizeBytes: 5,
    };
    const { message } = await begin({ ...image, media: file });
    expect(await stored(message.id)).toMatchObject({
      has_media: true,
      media_status: "STORED",
      media_key: file.key,
      media_mime_type: "image/png",
      media_size: 5,
    });
    expect(
      await sut.findSent(target.accountId, target.deviceId, message.id),
    ).toMatchObject({ media: file });

    const fromUrl = await begin({ ...image, idempotencyKey: "key-2" });
    expect(await stored(fromUrl.message.id)).toMatchObject({
      status: "PENDING",
      has_media: false,
      media_status: null,
      media_key: null,
    });
    expect(
      await sut.findSent(target.accountId, target.deviceId, fromUrl.message.id),
    ).toMatchObject({ media: null });
  });

  describe("findSent (what sending it again needs)", () => {
    it("brings the message as it was sent, only to its account and device", async () => {
      const other = await seedInstagram();
      try {
        const first = await begin();
        const { message } = await begin({
          idempotencyKey: "key-2",
          replyToMessageId: first.message.id,
        });
        expect(
          await sut.findSent(target.accountId, target.deviceId, message.id),
        ).toEqual({
          id: message.id,
          chatId,
          status: "PENDING",
          contentType: "text",
          outgoing: TEXT,
          content: { text: "olá" },
          media: null,
          replyToMessageId: first.message.id,
        });
        expect(
          await sut.findSent(other.accountId, target.deviceId, message.id),
        ).toBeNull();
        expect(
          await sut.findSent(target.accountId, other.deviceId, message.id),
        ).toBeNull();
      } finally {
        await other.remove();
      }
    });

    it("its request may be gone, or unreadable; a message that came is none", async () => {
      const { message } = await begin();
      for (const outgoing of [null, "v1.not-converted"]) {
        await prisma.message.update({
          where: { id: message.id },
          data: { outgoing },
        });
        expect(
          await sut.findSent(target.accountId, target.deviceId, message.id),
        ).toMatchObject({ id: message.id, outgoing: null });
      }
      const received = await prisma.message.findFirstOrThrow({
        where: { chat_id: chatId, type: "INBOUND" },
      });
      expect(
        await sut.findSent(target.accountId, target.deviceId, received.id),
      ).toBeNull();
      expect(await sut.findById(target.accountId, received.id)).toBeNull();
    });
  });

  it("what Meta took is as far as it goes before seen, with its mid", async () => {
    const { message } = await begin();
    await sut.complete(sendOf(message.id), "out-1");
    const row = await stored(message.id);
    expect(row).toMatchObject({
      status: "DELIVERY_ACK",
      wa_message_id: "out-1",
    });
    expect(row.delivered_at).not.toBeNull();
    expect(await eventTypes(target.deviceId)).toEqual([
      "message.received",
      "message.sent:pingo",
    ]);
    expect(await payloadsOf("message.sent")).toEqual([
      expect.objectContaining({
        messageId: message.id,
        chatId,
        messageType: "text",
        origin: "pingo",
        outboxId: message.id,
      }),
    ]);
  });

  it.each(["READ", "FAILED"] as const)(
    "never goes back from %s, which came first",
    async (status) => {
      const { message } = await begin();
      await prisma.message.update({
        where: { id: message.id },
        data: { status },
      });
      await sut.complete(sendOf(message.id), "out-1");
      expect(await stored(message.id)).toMatchObject({
        status,
        wa_message_id: "out-1",
        delivered_at: null,
      });
    },
  );

  it("a failure keeps its error, once, and tells it", async () => {
    const { message } = await begin();
    const send = { id: message.id, deviceId: target.deviceId };
    await sut.fail(
      send,
      { code: 100, reason: "invalid_request", details: "no" },
      NOW,
    );
    await sut.fail(
      send,
      { code: 1, reason: "interrupted", details: null },
      new Date(),
    );
    expect(await stored(message.id)).toMatchObject({
      status: "FAILED",
      failed_at: NOW,
      error_code: 100,
      error_reason: "invalid_request",
      error_details: "no",
    });
    expect(await sut.findById(target.accountId, message.id)).toMatchObject({
      status: "FAILED",
      error: { code: 100, reason: "invalid_request" },
    });
    const payloads = await payloadsOf("message.status");
    expect(payloads).toEqual([
      expect.objectContaining({
        outboxId: message.id,
        status: "FAILED",
        reason: "invalid_request",
        error: expect.objectContaining({
          code: 100,
          reason: "invalid_request",
        }),
      }),
    ]);
    expect(payloads[0]).not.toHaveProperty("messageType");
  });

  it("what Meta already took never fails", async () => {
    const { message } = await begin();
    await sut.complete(sendOf(message.id), "out-1");
    await sut.fail(
      { id: message.id, deviceId: target.deviceId },
      { code: 10, reason: "reply_window_closed", details: null },
      NOW,
    );
    expect(await stored(message.id)).toMatchObject({
      status: "DELIVERY_ACK",
      failed_at: null,
      error_reason: null,
    });
    expect(await payloadsOf("message.status")).toEqual([]);
  });

  it("a failure of Meta's window closes it here too, and our own check does not", async () => {
    const closesAt = (await chat()).close_window_at;
    expect(closesAt!.getTime()).toBeGreaterThan(Date.now());
    const closed = { reason: "reply_window_closed", details: null } as const;

    const ours = await begin();
    await sut.fail(
      { id: ours.message.id, deviceId: target.deviceId },
      { ...closed, code: null },
      new Date(),
    );
    expect((await chat()).close_window_at).toEqual(closesAt);

    const { message } = await begin({ idempotencyKey: "key-2" });
    await sut.fail(
      { id: message.id, deviceId: target.deviceId },
      { ...closed, code: 10 },
      new Date(),
    );
    expect((await chat()).close_window_at!.getTime()).toBeLessThanOrEqual(
      Date.now(),
    );
    expect(
      (await sut.findById(target.accountId, message.id))?.error,
    ).toMatchObject({
      reason: "reply_window_closed",
      action: null,
    });
  });

  it("a send of another device is neither completed nor failed", async () => {
    const other = await seedInstagram();
    try {
      const { message } = await begin();
      await sut.complete(
        { ...sendOf(message.id), deviceId: other.deviceId },
        "out-1",
      );
      await sut.fail(
        { id: message.id, deviceId: other.deviceId },
        { code: 1, reason: "interrupted", details: null },
        NOW,
      );
      expect(await stored(message.id)).toMatchObject({
        status: "PENDING",
        wa_message_id: null,
      });
    } finally {
      await other.remove();
    }
  });

  describe("a reaction", () => {
    const reactionOf = (react: boolean): InstagramOutgoing => ({
      kind: "reaction",
      mid: "m1",
      react,
    });
    const beginReaction = (react = true, idempotencyKey = "react-1") =>
      begin({
        idempotencyKey,
        outgoing: reactionOf(react),
        contentType: "reaction",
        content: {},
      });
    /** What the message `m1` shows as ours: the newest of our reactions that
     *  Meta took. */
    const ours = () =>
      prisma.$transaction((tx) =>
        shownReaction(tx, {
          deviceId: target.deviceId,
          chatId,
          chatJid: null,
          targetWaMessageId: "m1",
          fromMe: true,
          sender: null,
          senderName: null,
        }),
      );

    it("is saved as a row no chat shows, and its key is never used twice", async () => {
      const before = await chat();
      const first = await beginReaction();
      const again = await beginReaction();
      expect(first).toMatchObject({
        isNew: true,
        to: "998877",
        message: { isReaction: true, status: "PENDING" },
      });
      expect(again).toMatchObject({
        isNew: false,
        message: { id: first.message.id },
      });
      expect(await stored(first.message.id)).toMatchObject({
        content_type: "reaction",
        // What its target will show once Meta takes it, and which one it is.
        content: JSON.stringify({ reaction: { emoji: "❤️" } }),
        target_wa_message_id: "m1",
        status: "PENDING",
        outgoing: JSON.stringify(reactionOf(true)),
      });
      // The chat neither moves nor shows it.
      const after = await chat();
      expect(after.last_message_at).toEqual(before.last_message_at);
      expect(after.last_message).toEqual(before.last_message);
      expect(after.unread_count).toBe(before.unread_count);
      expect(
        await sut.findById(target.accountId, first.message.id),
      ).toMatchObject({ isReaction: true });
      expect(
        await sut.findById("another-account", first.message.id),
      ).toBeNull();
      expect(
        await sut.findSent(target.accountId, target.deviceId, first.message.id),
      ).toMatchObject({
        contentType: "reaction",
        outgoing: reactionOf(true),
      });
    });

    it("once Meta takes it, its target shows ❤ as ours; taking it back empties it", async () => {
      const { message } = await beginReaction();
      expect(await ours()).toBe("");
      await sut.complete(sendOf(message.id, reactionOf(true)), null);
      expect(await ours()).toBe("❤️");
      expect(await stored(message.id)).toMatchObject({
        status: "SERVER_ACK",
        wa_message_id: null,
      });
      expect(await eventTypes(target.deviceId)).not.toContain(
        "message.sent:pingo",
      );

      const back = await beginReaction(false, "react-2");
      expect(await stored(back.message.id)).toMatchObject({
        content: JSON.stringify({ reaction: { emoji: "" } }),
      });
      // Still shown while Meta did not take the removal.
      expect(await ours()).toBe("❤️");
      await sut.complete(sendOf(back.message.id, reactionOf(false)), null);
      expect(await ours()).toBe("");
      expect(await payloadsOf("message.sent")).toEqual([]);
      expect(await payloadsOf("message.reaction")).toMatchObject([
        { targetWaMessageId: "m1", emoji: "❤️", fromMe: true },
        { targetWaMessageId: "m1", emoji: "", fromMe: true },
      ]);
    });

    it("one already settled changes nothing on its target, and tells nothing again", async () => {
      const { message } = await beginReaction();
      const send = sendOf(message.id, reactionOf(true));
      await sut.complete(send, null);
      // The ❤ was taken back meanwhile, by a later send.
      const back = await beginReaction(false, "react-2");
      await sut.complete(sendOf(back.message.id, reactionOf(false)), null);
      await sut.complete(send, null);
      expect(await ours()).toBe("");
      expect(await payloadsOf("message.reaction")).toHaveLength(2);

      const failed = await beginReaction(true, "react-3");
      await sut.fail(
        { id: failed.message.id, deviceId: target.deviceId },
        { code: 100, reason: "invalid_request", details: null },
        new Date(),
      );
      await sut.complete(sendOf(failed.message.id, reactionOf(true)), null);
      expect(await ours()).toBe("");
      expect((await stored(failed.message.id)).status).toBe("FAILED");
      expect(await payloadsOf("message.reaction")).toHaveLength(2);
    });

    it("a refusal is kept on its row, and says it was a reaction", async () => {
      const { message } = await beginReaction();
      await sut.fail(
        { id: message.id, deviceId: target.deviceId },
        { code: 100, reason: "invalid_request", details: "no" },
        new Date(),
      );
      expect(await sut.findById(target.accountId, message.id)).toMatchObject({
        isReaction: true,
        status: "FAILED",
        error: { code: 100, reason: "invalid_request" },
      });
      expect(await ours()).toBe("");
      expect(await payloadsOf("message.status")).toEqual([
        expect.objectContaining({
          outboxId: message.id,
          status: "FAILED",
          messageType: "reaction",
        }),
      ]);
    });
  });
});
