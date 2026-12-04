import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import type { BeginOfficialSend } from "@modules/whatsapp-official/domain/repository/official-sends-repository.interface";
import type { OfficialOutgoing } from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { seedOfficial } from "@modules/whatsapp-official/test/official.seed";
import { ErrorCodes } from "@shared/error/error-codes";
import { noTestDatabase, seedDevice } from "@test/database";
import { PrismaOfficialSendsRepository } from "./prisma-official-sends.repository";

const at = (time: string): Date => new Date(`2026-01-01T${time}.000Z`);
const NOW = at("12:00:00");
const TEXT: OfficialOutgoing = {
  type: "text",
  text: { body: "oi", preview_url: true },
};
const REACTION: OfficialOutgoing = {
  type: "reaction",
  reaction: { message_id: "wamid.target", emoji: "👍" },
};

describe.skipIf(noTestDatabase)("PrismaOfficialSendsRepository", () => {
  const sut = new PrismaOfficialSendsRepository();
  let device: Awaited<ReturnType<typeof seedOfficial>>;

  const begin = (overrides: Partial<BeginOfficialSend> = {}) =>
    sut.begin({
      accountId: device.accountId,
      deviceId: device.deviceId,
      to: { phone: "5511" },
      idempotencyKey: randomUUID(),
      requestHash: "hash",
      source: "dashboard",
      sentByUserId: "user-1",
      outgoing: TEXT,
      content: { text: "oi" },
      hasMedia: false,
      mediaUploadId: null,
      templateId: null,
      replyToMessageId: null,
      now: NOW,
      ...overrides,
    });
  const beginReaction = (overrides: Partial<BeginOfficialSend> = {}) =>
    begin({ outgoing: REACTION, content: {}, ...overrides });
  /** What the request that saved it holds while Meta is asked. */
  const sendOf = (id: string, outgoing: OfficialOutgoing = TEXT) => ({
    id,
    accountId: device.accountId,
    deviceId: device.deviceId,
    outgoing,
  });
  const accepted = (waMessageId: string) => ({
    waMessageId,
    phone: "5511",
    bsuid: null,
  });
  const stored = (id: string) =>
    prisma.message.findUniqueOrThrow({ where: { id } });
  const chatOf = (id: string) =>
    prisma.chat.findUniqueOrThrow({ where: { id } });
  const events = () =>
    prisma.device_event.findMany({
      where: { device_id: device.deviceId },
      orderBy: { seq: "asc" },
    });
  const eventTypes = async () => (await events()).map(({ type }) => type);
  const statusPayloads = async () =>
    (await events())
      .filter(({ type }) => type === "message.status")
      .map(({ payload }) => payload);

  beforeEach(async () => {
    device = await seedOfficial();
  });
  afterEach(() => device.remove());

  it("a message is in its chat as soon as it is accepted", async () => {
    const { message, isNew } = await begin();
    expect(isNew).toBe(true);
    expect(message).toMatchObject({ status: "PENDING", error: null });
    expect(await stored(message.id)).toMatchObject({
      chat_id: message.chatId,
      type: "OUTBOUND",
      content_type: "text",
      status: "PENDING",
      source: "dashboard",
      sent_by_user_id: "user-1",
      wa_message_id: null,
      occurred_at: NOW,
    });
    const chat = await prisma.chat.findUniqueOrThrow({
      where: { id: message.chatId },
    });
    expect(chat).toMatchObject({
      phone: "5511",
      bsuid: null,
      close_window_at: null,
      last_message_at: NOW,
      last_message: { id: message.id, status: "PENDING" },
    });
  });

  it("a send brings back a deleted chat (F5)", async () => {
    const { message } = await begin();
    await prisma.chat.update({
      where: { id: message.chatId },
      data: { deleted_at: NOW },
    });
    const next = await begin({ now: at("12:05:00") });
    expect(next.message.chatId).toBe(message.chatId);
    expect(
      (await prisma.chat.findUniqueOrThrow({ where: { id: message.chatId } }))
        .deleted_at,
    ).toBeNull();
  });

  describe("openChat (Nova conversa)", () => {
    const open = (phone = "5511988887777") =>
      sut.openChat({
        accountId: device.accountId,
        deviceId: device.deviceId,
        phone,
      });

    it("creates the chat of the phone, with no place in the inbox and no window", async () => {
      const chatId = await open();
      const chat = await prisma.chat.findUniqueOrThrow({
        where: { id: chatId },
      });
      expect(chat).toMatchObject({
        type: "WHATSAPP_OFFICIAL",
        phone: "5511988887777",
        // Nothing was said: the inbox lists it at its first message.
        last_message_at: null,
        close_window_at: null,
        deleted_at: null,
      });
    });

    it("finds the chat a send uses, keeps its place, and brings it back if deleted", async () => {
      const { message } = await begin({ to: { phone: "5511988887777" } });
      await prisma.chat.update({
        where: { id: message.chatId },
        data: { deleted_at: NOW },
      });

      expect(await open("5511988887777")).toBe(message.chatId);
      expect(
        await prisma.chat.findUniqueOrThrow({ where: { id: message.chatId } }),
      ).toMatchObject({ deleted_at: null, last_message_at: NOW });
    });
  });

  it("tells who the chat belongs to, to the request that sends it", async () => {
    const first = await begin({ to: { phone: "5511" } });
    expect(first.to).toEqual({ phone: "5511", bsuid: null });
    await prisma.chat.update({
      where: { id: first.message.chatId },
      data: { bsuid: "BR.1" },
    });
    const next = await begin({ to: { chatId: first.message.chatId } });
    expect(next.to).toEqual({ phone: "5511", bsuid: "BR.1" });
  });

  it("a file sent from an upload is linked to its message's media", async () => {
    const upload = await prisma.media_upload.create({
      data: {
        account_id: device.accountId,
        storage_key: randomUUID(),
        mime_type: "image/png",
        size_bytes: 1,
      },
    });
    const image = {
      outgoing: {
        type: "image" as const,
        image: { link: "https://s3.test/a" },
      },
      content: { media: {} },
      hasMedia: true,
    };
    const { message } = await begin({ ...image, mediaUploadId: upload.id });
    const plain = await begin(image);
    // Sent again after its upload was purged: it is saved, with no upload.
    const gone = await begin({ ...image, mediaUploadId: randomUUID() });
    const uploadOf = async (messageId: string) =>
      (
        await prisma.message_media.findUniqueOrThrow({
          where: { message_id: messageId },
        })
      ).upload_id;
    expect((await stored(message.id)).media_upload_id).toBe(upload.id);
    expect(await uploadOf(message.id)).toBe(upload.id);
    expect(await uploadOf(plain.message.id)).toBeNull();
    expect(await stored(gone.message.id)).toMatchObject({
      status: "PENDING",
      has_media: true,
      media_upload_id: null,
    });
    expect(await uploadOf(gone.message.id)).toBeNull();
  });

  it("one key is one message, even with requests at the same time", async () => {
    const idempotencyKey = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        begin({ idempotencyKey, to: { phone: `55${i}0000000` } }),
      ),
    );
    const created = results.filter(({ isNew }) => isNew);
    expect(created).toHaveLength(1);
    expect(new Set(results.map(({ message }) => message.id)).size).toBe(1);
    // Only the one that saved it is told who to send it to.
    expect(created[0]?.to).not.toBeNull();
    for (const result of results.filter(({ isNew }) => !isNew)) {
      expect(result.to).toBeNull();
    }
    // The others left nothing behind, not even their chats.
    expect(
      await prisma.chat.count({ where: { device_id: device.deviceId } }),
    ).toBe(1);
    expect(
      await prisma.message.count({ where: { device_id: device.deviceId } }),
    ).toBe(1);

    // And later, the same key is the same message, with its request.
    const again = await begin({ idempotencyKey, requestHash: "other" });
    expect(again).toMatchObject({
      isNew: false,
      to: null,
      message: { id: created[0]?.message.id, requestHash: "hash" },
    });
    expect(
      await sut.findByIdempotencyKey(device.deviceId, idempotencyKey),
    ).toMatchObject({ id: created[0]?.message.id });
  });

  it("keeps what it sends in clear, once, in the message", async () => {
    const outgoing = {
      type: "text" as const,
      text: { body: "a\u0000b", preview_url: true },
    };
    const { message } = await begin({ outgoing, content: { text: "oi" } });
    expect(await stored(message.id)).toMatchObject({
      content: '{"text":"oi"}',
      outgoing: JSON.stringify(outgoing),
      raw: null,
      request_hash: "hash",
    });
    expect(
      (await sut.findSent(device.accountId, device.deviceId, message.id))
        ?.outgoing,
    ).toEqual(outgoing);
  });

  describe("findSent (what sending it again needs)", () => {
    it("brings the message as it was sent", async () => {
      const first = await begin();
      const { message } = await begin({
        to: { chatId: first.message.chatId },
        replyToMessageId: first.message.id,
      });
      expect(
        await sut.findSent(device.accountId, device.deviceId, message.id),
      ).toEqual({
        id: message.id,
        chatId: message.chatId,
        status: "PENDING",
        contentType: "text",
        outgoing: TEXT,
        content: { text: "oi" },
        hasMedia: false,
        mediaUploadId: null,
        templateId: null,
        replyToMessageId: first.message.id,
      });
    });

    it.each([null, "v1.not-converted"])(
      "still finds one whose request is %j, which cannot be read",
      async (outgoing) => {
        const { message } = await begin();
        await prisma.message.update({
          where: { id: message.id },
          data: { outgoing },
        });
        expect(
          await sut.findSent(device.accountId, device.deviceId, message.id),
        ).toMatchObject({ id: message.id, outgoing: null });
      },
    );

    it("never one of another account or device, a deleted one, or one that came", async () => {
      const other = await seedOfficial();
      try {
        const { message } = await begin();
        const find = (accountId: string, deviceId: string, id = message.id) =>
          sut.findSent(accountId, deviceId, id);
        expect(await find(other.accountId, device.deviceId)).toBeNull();
        expect(await find(device.accountId, other.deviceId)).toBeNull();
        expect(await find(other.accountId, other.deviceId)).toBeNull();

        const inbound = await prisma.message.create({
          data: {
            account_id: device.accountId,
            device_id: device.deviceId,
            chat_id: message.chatId,
            type: "INBOUND",
            content_type: "text",
            content: "{}",
            wa_message_id: "wamid.in",
            occurred_at: NOW,
          },
        });
        expect(await find(device.accountId, device.deviceId, inbound.id)).toBe(
          null,
        );
        await prisma.message.update({
          where: { id: message.id },
          data: { deleted_at: NOW, deleted_scope: "ME" },
        });
        expect(await find(device.accountId, device.deviceId)).toBeNull();
      } finally {
        await other.remove();
      }
    });
  });

  it("never writes in a chat of another device, or of the other type", async () => {
    const other = await seedOfficial();
    const unofficial = await seedDevice();
    try {
      const { message } = await sut.begin({
        accountId: other.accountId,
        deviceId: other.deviceId,
        to: { phone: "5599" },
        idempotencyKey: "k",
        requestHash: "h",
        source: "api",
        sentByUserId: null,
        outgoing: TEXT,
        content: {},
        hasMedia: false,
        mediaUploadId: null,
        templateId: null,
        replyToMessageId: null,
        now: NOW,
      });
      const chat = await prisma.chat.create({
        data: {
          account_id: unofficial.accountId,
          device_id: unofficial.deviceId,
          jid: "1@lid",
        },
      });
      for (const chatId of [message.chatId, chat.id, randomUUID()]) {
        await expect(begin({ to: { chatId } })).rejects.toMatchObject({
          code: ErrorCodes.CHAT_NOT_FOUND,
        });
      }
      // And nothing of it was saved.
      expect(
        await prisma.message.count({ where: { device_id: device.deviceId } }),
      ).toBe(0);
      expect(await sut.findById(device.accountId, message.id)).toBeNull();
      expect(await sut.findById(other.accountId, message.id)).not.toBeNull();
    } finally {
      await other.remove();
      await unofficial.remove();
    }
  });

  it("findById only knows a send: never a message that came", async () => {
    const { message } = await begin();
    const inbound = await prisma.message.create({
      data: {
        account_id: device.accountId,
        device_id: device.deviceId,
        chat_id: message.chatId,
        type: "INBOUND",
        content_type: "text",
        content: "{}",
        wa_message_id: "wamid.in",
        occurred_at: NOW,
      },
    });
    expect(await sut.findById(device.accountId, inbound.id)).toBeNull();
    expect(await sut.findById(device.accountId, message.id)).toMatchObject({
      id: message.id,
      deviceId: device.deviceId,
      chatId: message.chatId,
      requestHash: "hash",
      status: "PENDING",
      error: null,
    });
  });

  it("what Meta accepted is told, with its id", async () => {
    const { message } = await begin();
    await sut.complete(sendOf(message.id), {
      waMessageId: "wamid.1",
      phone: "5511",
      bsuid: "BR.1",
    });
    expect(await stored(message.id)).toMatchObject({
      status: "SERVER_ACK",
      wa_message_id: "wamid.1",
    });
    expect(await chatOf(message.chatId)).toMatchObject({
      phone: "5511",
      bsuid: "BR.1",
    });
    const sent = await events();
    expect(sent.map(({ type }) => type)).toEqual(["message.sent"]);
    expect(sent[0]?.payload).toMatchObject({
      messageId: message.id,
      chatId: message.chatId,
      messageType: "text",
      origin: "pingo",
      outboxId: message.id,
    });
  });

  it.each(["DELIVERY_ACK", "READ", "FAILED"] as const)(
    "a %s status that came first is never taken back",
    async (status) => {
      const { message } = await begin();
      await prisma.message.update({
        where: { id: message.id },
        data: { status },
      });
      await sut.complete(sendOf(message.id), accepted("wamid.1"));
      expect(await stored(message.id)).toMatchObject({
        status,
        wa_message_id: "wamid.1",
      });
    },
  );

  it("stores each kind as the type of a received one", async () => {
    const { message } = await begin({
      outgoing: {
        type: "contacts",
        contacts: [{ name: { formatted_name: "Ana", first_name: "Ana" } }],
      },
      content: { contacts: [{ name: "Ana" }] },
    });
    const buttons = await begin({
      outgoing: {
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: "Sim?" },
          action: {
            buttons: [{ type: "reply", reply: { id: "y", title: "Sim" } }],
          },
        },
      },
      content: {
        text: "Sim?",
        interactive: { kind: "buttons", buttons: [{ id: "y", title: "Sim" }] },
      },
    });
    expect((await stored(message.id)).content_type).toBe("contact");
    expect((await stored(buttons.message.id)).content_type).toBe("interactive");
  });

  it("a reaction Meta accepted is on its target, as ours, and is no message", async () => {
    const { message: first } = await begin();
    const chatId = first.chatId;
    await sut.complete(sendOf(first.id), accepted("wamid.target"));
    const later = at("13:00:00");
    const { message } = await beginReaction({ to: { chatId }, now: later });
    expect(await stored(message.id)).toMatchObject({
      content_type: "reaction",
      content: "{}",
      status: "PENDING",
    });
    // It does not move the chat up, nor show in its line.
    expect(await chatOf(chatId)).toMatchObject({
      last_message_at: NOW,
      last_message: { id: first.id },
    });
    // Nothing is on the target while Meta did not take it.
    expect(
      await prisma.message_reaction.findMany({ where: { chat_id: chatId } }),
    ).toEqual([]);

    await sut.complete(sendOf(message.id, REACTION), accepted("wamid.2"));
    expect(await stored(message.id)).toMatchObject({
      status: "SERVER_ACK",
      wa_message_id: "wamid.2",
    });
    expect(
      await prisma.message_reaction.findMany({ where: { chat_id: chatId } }),
    ).toEqual([
      expect.objectContaining({
        target_wa_message_id: "wamid.target",
        reactor: "me",
        from_me: true,
        emoji: "👍",
      }),
    ]);
    // The reaction tells itself; no `message.sent` says a message left.
    expect(await eventTypes()).toEqual(["message.sent", "message.reaction"]);
  });

  it("the status of a reaction we sent says it was one: no message has its id", async () => {
    const { message: reaction } = await beginReaction();
    const { message: text } = await begin({ to: { chatId: reaction.chatId } });
    const failed = { code: null, reason: "expired", details: null } as const;
    for (const { id } of [reaction, text]) {
      await sut.fail({ id, deviceId: device.deviceId }, failed, NOW);
    }

    const payloads = await statusPayloads();
    expect(payloads).toEqual([
      expect.objectContaining({
        outboxId: reaction.id,
        status: "FAILED",
        messageType: "reaction",
      }),
      expect.objectContaining({ outboxId: text.id, status: "FAILED" }),
    ]);
    expect(payloads[1]).not.toHaveProperty("messageType");
  });

  it("a failure keeps its error, and is final", async () => {
    const { message } = await begin();
    const send = { id: message.id, deviceId: device.deviceId };
    const error = {
      code: 132001,
      reason: "template_unavailable",
      details: "Template name does not exist",
    } as const;
    await sut.fail(send, error, NOW);
    await sut.fail(send, { ...error, code: 1 }, at("12:30:00"));
    expect(await sut.findById(device.accountId, message.id)).toMatchObject({
      status: "FAILED",
      error: { ...error, action: "sync_templates" },
    });
    expect(await stored(message.id)).toMatchObject({
      status: "FAILED",
      failed_at: NOW,
      error_code: 132001,
      error_reason: "template_unavailable",
      error_details: "Template name does not exist",
    });
    expect(await eventTypes()).toEqual(["message.status"]);
    expect(await statusPayloads()).toEqual([
      {
        outboxId: message.id,
        status: "FAILED",
        reason: "template_unavailable",
        error: expect.objectContaining({ ...error, action: "sync_templates" }),
      },
    ]);
  });

  it.each(["SERVER_ACK", "DELIVERY_ACK", "READ"] as const)(
    "what is already %s never fails",
    async (status) => {
      const { message } = await begin();
      await prisma.message.update({
        where: { id: message.id },
        data: { status },
      });
      await sut.fail(
        { id: message.id, deviceId: device.deviceId },
        { code: 131047, reason: "window_closed", details: null },
        NOW,
      );
      expect(await stored(message.id)).toMatchObject({
        status,
        failed_at: null,
        error_code: null,
        error_reason: null,
      });
      expect(await eventTypes()).toEqual([]);
      // And the window of its chat stays as it was.
      expect((await chatOf(message.chatId)).close_window_at).toBeNull();
    },
  );

  it("Meta closes the window, and our own check does not", async () => {
    const closesAt = new Date("2026-01-02T08:00:00.000Z");
    const closed = { reason: "window_closed", details: null } as const;
    for (const [code, expected] of [
      [null, closesAt],
      [131047, NOW],
    ] as const) {
      const { message } = await begin();
      await prisma.chat.update({
        where: { id: message.chatId },
        data: { close_window_at: closesAt },
      });
      await sut.fail(
        { id: message.id, deviceId: device.deviceId },
        { ...closed, code },
        NOW,
      );
      expect((await chatOf(message.chatId)).close_window_at).toEqual(expected);
    }
  });

  it("a send of another device is neither completed nor failed", async () => {
    const other = await seedOfficial();
    try {
      const { message } = await begin();
      await sut.complete(
        { ...sendOf(message.id), deviceId: other.deviceId },
        { waMessageId: "wamid.1", phone: null, bsuid: null },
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

  it("the database refuses what mixes devices, accounts or types", async () => {
    const { message } = await begin();
    const other = await seedOfficial();
    const id = message.id;
    try {
      const refused = [
        prisma.message.update({
          where: { id },
          data: { account_id: other.accountId },
        }),
        prisma.message.update({
          where: { id },
          data: { device_id: other.deviceId },
        }),
        prisma.device_whatsapp_official.update({
          where: { device_id: device.deviceId },
          data: { official_account_id: other.officialAccountId },
        }),
      ];
      for (const result of await Promise.allSettled(refused)) {
        expect(result).toMatchObject({
          status: "rejected",
          reason: { code: "P2003" },
        });
      }
    } finally {
      await other.remove();
    }
  });

  it("knows which device uploaded a file, and when", async () => {
    const other = await seedOfficial();
    try {
      await sut.saveMedia(device.deviceId, "900", at("10:00:00"));
      const has = (id: string, since: Date) => sut.hasMedia(id, "900", since);
      expect(await has(device.deviceId, at("10:00:00"))).toBe(true);
      expect(await has(device.deviceId, at("10:00:01"))).toBe(false);
      expect(await has(other.deviceId, at("10:00:00"))).toBe(false);

      await sut.saveMedia(device.deviceId, "900", at("11:00:00"));
      await sut.purgeMedia(at("11:00:00"));
      expect(await has(device.deviceId, at("11:00:00"))).toBe(true);
      await sut.purgeMedia(at("11:00:01"));
      expect(await has(device.deviceId, at("10:00:00"))).toBe(false);
    } finally {
      await other.remove();
    }
  });
});
