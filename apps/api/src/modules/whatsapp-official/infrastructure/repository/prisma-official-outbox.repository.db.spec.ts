import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import type { EnqueueOfficialData } from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import { seedOfficial } from "@modules/whatsapp-official/test/official.seed";
import { ErrorCodes } from "@shared/error/error-codes";
import { noTestDatabase, seedDevice } from "@test/database";
import { PrismaOfficialOutboxRepository } from "./prisma-official-outbox.repository";

const at = (time: string): Date => new Date(`2026-01-01T${time}.000Z`);
const NOW = at("12:00:00");
const LEASE = at("12:01:00");

describe.skipIf(noTestDatabase)("PrismaOfficialOutboxRepository", () => {
  const sut = new PrismaOfficialOutboxRepository();
  let device: Awaited<ReturnType<typeof seedOfficial>>;

  const enqueue = (overrides: Partial<EnqueueOfficialData> = {}) =>
    sut.enqueue({
      accountId: device.accountId,
      deviceId: device.deviceId,
      to: { phone: "5511" },
      idempotencyKey: randomUUID(),
      requestHash: "hash",
      source: "dashboard",
      sentByUserId: "user-1",
      outgoing: { type: "text", text: { body: "oi", preview_url: true } },
      content: { text: "oi" },
      hasMedia: false,
      templateId: null,
      replyToMessageId: null,
      expiresAt: at("20:00:00"),
      now: NOW,
      ...overrides,
    });
  const stored = (id: string) =>
    prisma.message.findUniqueOrThrow({ where: { id } });
  const queueRow = (id: string) =>
    prisma.whatsapp_official_outbox.findUniqueOrThrow({ where: { id } });
  const eventTypes = async () =>
    (
      await prisma.device_event.findMany({
        where: { device_id: device.deviceId },
        orderBy: { seq: "asc" },
      })
    ).map(({ type }) => type);

  beforeEach(async () => {
    device = await seedOfficial();
  });
  afterEach(() => device.remove());

  it("a message is in its chat as soon as it is accepted", async () => {
    const { message, isNew } = await enqueue();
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
    const { message } = await enqueue();
    await prisma.chat.update({
      where: { id: message.chatId },
      data: { deleted_at: NOW },
    });
    const next = await enqueue({ now: at("12:05:00") });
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

    it("creates the chat of the phone, with its contact, no place in the inbox and no window", async () => {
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
      expect(chat.contact_id).not.toBeNull();
    });

    it("finds the chat a send uses, keeps its place, and brings it back if deleted", async () => {
      const { message } = await enqueue({ to: { phone: "5511988887777" } });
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

  it("a file sent from an upload is linked to its message's media", async () => {
    const image = {
      outgoing: {
        type: "image" as const,
        image: { link: "https://s3.test/a" },
      },
      content: { media: {} },
      hasMedia: true,
    };
    const { message } = await enqueue({ ...image, mediaUploadId: "upload-1" });
    const plain = await enqueue(image);
    const uploadOf = async (messageId: string) =>
      (
        await prisma.message_media.findUniqueOrThrow({
          where: { message_id: messageId },
        })
      ).upload_id;
    expect(await uploadOf(message.id)).toBe("upload-1");
    expect(await uploadOf(plain.message.id)).toBeNull();
  });

  it("one key is one message, even with requests at the same time", async () => {
    const idempotencyKey = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        enqueue({ idempotencyKey, to: { phone: `55${i}0000000` } }),
      ),
    );
    expect(results.filter(({ isNew }) => isNew)).toHaveLength(1);
    expect(new Set(results.map(({ message }) => message.id)).size).toBe(1);
    // The others left nothing behind, not even their chats.
    expect(
      await prisma.chat.count({ where: { device_id: device.deviceId } }),
    ).toBe(1);
    expect(
      await prisma.message.count({ where: { device_id: device.deviceId } }),
    ).toBe(1);
  });

  it("keeps what it sends in clear, once, in the message", async () => {
    const outgoing = {
      type: "text" as const,
      text: { body: "a\u0000b", preview_url: true },
    };
    const { message } = await enqueue({ outgoing, content: { text: "oi" } });
    expect(await stored(message.id)).toMatchObject({
      content: '{"text":"oi"}',
      raw: JSON.stringify(outgoing),
    });
    const claimed = await sut.claimNext(message.chatId, NOW, LEASE);
    expect(claimed?.outgoing).toEqual(outgoing);
  });

  it.each([null, "v1.not-converted"])(
    "claims a message whose request is %j, which cannot be read",
    async (raw) => {
      const { message } = await enqueue();
      await prisma.message.update({ where: { id: message.id }, data: { raw } });
      const claimed = await sut.claimNext(message.chatId, NOW, LEASE);
      expect(claimed).toMatchObject({ id: message.id, outgoing: null });
    },
  );

  it("never writes in a chat of another device, or of the other type", async () => {
    const other = await seedOfficial();
    const unofficial = await seedDevice();
    try {
      const { message } = await sut.enqueue({
        ...other,
        to: { phone: "5599" },
        idempotencyKey: "k",
        requestHash: "h",
        source: "api",
        sentByUserId: null,
        outgoing: { type: "text" },
        content: {},
        hasMedia: false,
        templateId: null,
        replyToMessageId: null,
        expiresAt: LEASE,
        now: NOW,
      });
      const chat = await prisma.chat.create({
        data: {
          account_id: unofficial.accountId,
          device_id: unofficial.deviceId,
          jid: "1@lid",
        },
      });
      for (const chatId of [message.chatId, chat.id]) {
        await expect(enqueue({ to: { chatId } })).rejects.toMatchObject({
          code: ErrorCodes.CHAT_NOT_FOUND,
        });
      }
      expect(await sut.findById(device.accountId, message.id)).toBeNull();
      expect(await sut.findById(other.accountId, message.id)).not.toBeNull();
    } finally {
      await other.remove();
      await unofficial.remove();
    }
  });

  it("only one worker gets a message, and it says so before it leaves", async () => {
    const { message } = await enqueue();
    const claims = await Promise.all(
      Array.from({ length: 6 }, () =>
        sut.claimNext(message.chatId, NOW, LEASE),
      ),
    );
    const claimed = claims.filter((claim) => claim !== null);
    expect(claimed).toHaveLength(1);
    expect(claimed[0]).toMatchObject({
      id: message.id,
      accountId: device.accountId,
      attempts: 1,
      outgoing: { type: "text", text: { body: "oi" } },
      to: { phone: "5511", bsuid: null },
    });
    expect((await stored(message.id)).status).toBe("SENDING");
    expect(await sut.nextAttemptAt(message.chatId)).toEqual(LEASE);
  });

  it("keeps the order of a chat, and one chat does not hold another", async () => {
    const first = (await enqueue()).message;
    const second = (
      await enqueue({
        to: { chatId: first.chatId },
        now: new Date(NOW.getTime() + 1),
      })
    ).message;
    const other = (await enqueue({ to: { phone: "5522" } })).message;
    const later = at("12:00:30");

    const claimed = await sut.claimNext(first.chatId, later, LEASE);
    expect(claimed?.id).toBe(first.id);
    expect(await sut.claimNext(first.chatId, later, LEASE)).toBeNull();
    expect((await sut.claimNext(other.chatId, later, LEASE))?.id).toBe(
      other.id,
    );

    // It waits for its next attempt, and the second one waits with it.
    await sut.reschedule(first.id, at("12:05:00"));
    expect((await stored(first.id)).status).toBe("PENDING");
    expect(await sut.claimNext(first.chatId, later, LEASE)).toBeNull();
    expect(await sut.nextAttemptAt(first.chatId)).toEqual(at("12:05:00"));

    const again = await sut.claimNext(
      first.chatId,
      at("12:05:00"),
      at("12:06:00"),
    );
    expect(again).toMatchObject({ id: first.id, attempts: 2 });
    await sut.complete(again!, {
      waMessageId: "wamid.1",
      phone: null,
      bsuid: null,
    });
    expect(
      (await sut.claimNext(first.chatId, at("12:05:01"), at("12:06:01")))?.id,
    ).toBe(second.id);
  });

  it("what Meta accepted is told, with its id", async () => {
    const { message } = await enqueue();
    const claimed = await sut.claimNext(message.chatId, NOW, LEASE);
    await sut.complete(claimed!, {
      waMessageId: "wamid.1",
      phone: "5511",
      bsuid: "BR.1",
    });
    expect(await stored(message.id)).toMatchObject({
      status: "SERVER_ACK",
      wa_message_id: "wamid.1",
    });
    expect((await queueRow(message.id)).status).toBe("SERVER_ACK");
    expect(
      await prisma.chat.findUnique({ where: { id: message.chatId } }),
    ).toMatchObject({ phone: "5511", bsuid: "BR.1" });
    expect(await eventTypes()).toEqual(["message.sent"]);
    expect(await sut.nextAttemptAt(message.chatId)).toBeNull();
  });

  it("stores each kind as the type of a received one", async () => {
    const { message } = await enqueue({
      outgoing: {
        type: "contacts",
        contacts: [{ name: { formatted_name: "Ana", first_name: "Ana" } }],
      },
      content: { contacts: [{ name: "Ana" }] },
    });
    const buttons = await enqueue({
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
    const { message: first } = await enqueue();
    const chatId = first.chatId;
    await prisma.message.update({
      where: { id: first.id },
      data: { wa_message_id: "wamid.target" },
    });
    const later = at("13:00:00");
    const { message } = await enqueue({
      to: { chatId },
      outgoing: {
        type: "reaction",
        reaction: { message_id: "wamid.target", emoji: "👍" },
      },
      content: {},
      now: later,
    });
    expect(await stored(message.id)).toMatchObject({
      content_type: "reaction",
      content: "{}",
    });
    // It does not move the chat up, nor show in its line.
    expect(
      await prisma.chat.findUniqueOrThrow({ where: { id: chatId } }),
    ).toMatchObject({ last_message_at: NOW, last_message: { id: first.id } });

    await sut.complete((await sut.claimNext(chatId, NOW, LEASE))!, {
      waMessageId: "wamid.1",
      phone: "5511",
      bsuid: null,
    });
    expect(
      await prisma.message_reaction.findMany({ where: { chat_id: chatId } }),
    ).toEqual([]);
    await sut.complete((await sut.claimNext(chatId, later, LEASE))!, {
      waMessageId: "wamid.2",
      phone: "5511",
      bsuid: null,
    });
    expect(await stored(message.id)).toMatchObject({ status: "SERVER_ACK" });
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
    expect(await eventTypes()).toEqual(["message.sent", "message.reaction"]);
  });

  const enqueueReaction = (now = NOW) =>
    enqueue({
      outgoing: {
        type: "reaction",
        reaction: { message_id: "wamid.target", emoji: "👍" },
      },
      content: {},
      now,
    });
  const statusPayloads = async () =>
    (
      await prisma.device_event.findMany({
        where: { device_id: device.deviceId, type: "message.status" },
        orderBy: { seq: "asc" },
      })
    ).map(({ payload }) => payload);

  it("the status of a reaction we sent says it was one: no message has its id", async () => {
    // In this order: the oldest of the chat is the one a worker takes.
    const { message: interrupted } = await enqueueReaction(at("11:59:58"));
    const { message: reaction } = await enqueueReaction(at("11:59:59"));
    const { message: text } = await enqueue({
      to: { chatId: reaction.chatId },
    });
    const failed = { code: null, reason: "expired", details: null } as const;

    const claimed = await sut.claimNext(reaction.chatId, NOW, LEASE);
    expect(claimed?.id).toBe(interrupted.id);
    await sut.markUncertain(claimed!.id, device.deviceId);
    await sut.fail(
      { id: reaction.id, deviceId: device.deviceId, chatId: reaction.chatId },
      failed,
      NOW,
    );
    await sut.fail(
      { id: text.id, deviceId: device.deviceId, chatId: text.chatId },
      failed,
      NOW,
    );

    const payloads = await statusPayloads();
    expect(payloads).toEqual([
      {
        outboxId: interrupted.id,
        status: "UNCERTAIN",
        messageType: "reaction",
      },
      expect.objectContaining({
        outboxId: reaction.id,
        status: "FAILED",
        messageType: "reaction",
      }),
      expect.objectContaining({ outboxId: text.id, status: "FAILED" }),
    ]);
    expect(payloads[2]).not.toHaveProperty("messageType");
  });

  it("a failure keeps its error, frees the chat and is final", async () => {
    const { message } = await enqueue();
    const claimed = await sut.claimNext(message.chatId, NOW, LEASE);
    const error = {
      code: 132001,
      reason: "template_unavailable",
      details: "Template name does not exist",
    } as const;
    await sut.fail(claimed!, error, NOW);
    await sut.fail(claimed!, { ...error, code: 1 }, NOW);
    expect(await sut.findById(device.accountId, message.id)).toMatchObject({
      status: "FAILED",
      error: { ...error, action: "sync_templates" },
    });
    expect((await stored(message.id)).failed_at).toEqual(NOW);
    expect(await eventTypes()).toEqual(["message.status"]);
    await sut.reschedule(message.id, NOW);
    expect((await queueRow(message.id)).status).toBe("FAILED");
  });

  it("Meta closes the window, and our own check does not", async () => {
    const closesAt = new Date("2026-01-02T08:00:00.000Z");
    const closed = { reason: "window_closed", details: null } as const;
    for (const [code, expected] of [
      [null, closesAt],
      [131047, NOW],
    ] as const) {
      const { message } = await enqueue();
      await prisma.chat.update({
        where: { id: message.chatId },
        data: { close_window_at: closesAt },
      });
      const claimed = await sut.claimNext(message.chatId, NOW, LEASE);
      expect(claimed?.windowClosesAt).toEqual(closesAt);
      await sut.fail(claimed!, { ...closed, code }, NOW);
      const chat = await prisma.chat.findUnique({
        where: { id: message.chatId },
      });
      expect(chat?.close_window_at).toEqual(expected);
    }
  });

  it("a crash in the middle of a send never becomes another send", async () => {
    const { message } = await enqueue();
    await sut.claimNext(message.chatId, NOW, LEASE);
    await sut.settleStale(LEASE); // its lease did not end yet
    expect((await stored(message.id)).status).toBe("SENDING");

    await sut.settleStale(at("12:01:01"));
    expect((await stored(message.id)).status).toBe("UNCERTAIN");
    expect((await queueRow(message.id)).status).toBe("UNCERTAIN");
    expect(
      await sut.claimNext(message.chatId, at("12:02:00"), at("12:03:00")),
    ).toBeNull();
  });

  it("the next message does not wait for the sweep to settle it", async () => {
    const { message } = await enqueue();
    const next = await enqueue({
      to: { chatId: message.chatId },
      now: new Date(NOW.getTime() + 1),
    });
    await sut.claimNext(message.chatId, NOW, LEASE);
    expect(await sut.claimNext(message.chatId, LEASE, LEASE)).toBeNull();
    expect(await sut.nextAttemptAt(message.chatId)).toEqual(LEASE);

    const claimed = await sut.claimNext(
      message.chatId,
      at("12:01:01"),
      at("12:03:00"),
    );
    expect(claimed?.id).toBe(next.message.id);
    expect((await stored(message.id)).status).toBe("UNCERTAIN");
    expect((await queueRow(message.id)).status).toBe("UNCERTAIN");
  });

  it("what was not sent in time fails", async () => {
    const { message } = await enqueue({ expiresAt: at("12:30:00") });
    await sut.settleStale(at("12:29:00"));
    expect((await stored(message.id)).status).toBe("PENDING");
    await sut.settleStale(at("12:31:00"));
    expect(await stored(message.id)).toMatchObject({
      status: "FAILED",
      error_code: null,
      error_reason: "expired",
    });
  });

  it("lists the chats whose oldest message is overdue", async () => {
    const waiting = (await enqueue()).message;
    const sending = (await enqueue({ to: { phone: "5522" } })).message;
    await enqueue({
      to: { chatId: sending.chatId },
      now: new Date(NOW.getTime() + 1),
    });
    await sut.claimNext(sending.chatId, NOW, LEASE);
    const overdue = await sut.listOverdue(at("12:00:10"), 10_000);
    expect(overdue).toContain(waiting.chatId);
    expect(overdue).not.toContain(sending.chatId);
    expect(await sut.listOverdue(NOW, 10_000)).not.toContain(waiting.chatId);
  });

  it("goes away with its message, and does not hold the chat", async () => {
    const gone = (await enqueue()).message;
    const next = (await enqueue()).message;
    await prisma.message.delete({ where: { id: gone.id } });
    expect(await sut.findById(device.accountId, gone.id)).toBeNull();
    expect((await sut.claimNext(next.chatId, NOW, LEASE))?.id).toBe(next.id);
  });

  it("the database refuses what mixes devices, accounts or types", async () => {
    const { message } = await enqueue();
    const other = await seedOfficial();
    const unofficial = await seedDevice();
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
        prisma.whatsapp_official_outbox.update({
          where: { id },
          data: { device_id: other.deviceId },
        }),
        prisma.device_whatsapp_official.update({
          where: { device_id: device.deviceId },
          data: { official_account_id: other.officialAccountId },
        }),
        prisma.outbox_message.create({
          data: {
            device_id: device.deviceId,
            idempotency_key: "k",
            request_hash: "h",
            to_jid: "j",
            type: "text",
            content: "x",
            expires_at: NOW,
          },
        }),
        prisma.whatsapp_official_outbox.update({
          where: { id },
          data: { device_id: unofficial.deviceId },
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
      await unofficial.remove();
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

  it("the purge takes the row of a reaction we sent once it is over, not before", async () => {
    const { message: done } = await enqueueReaction();
    await sut.complete((await sut.claimNext(done.chatId, NOW, LEASE))!, {
      waMessageId: "wamid.r",
      phone: "5511",
      bsuid: null,
    });
    const { message: waiting } = await enqueueReaction();
    const { message: text } = await enqueue({ to: { chatId: done.chatId } });
    await prisma.whatsapp_official_outbox.update({
      where: { id: text.id },
      data: { status: "READ" },
    });
    await prisma.message.update({
      where: { id: text.id },
      data: { status: "READ" },
    });
    const kept = async (id: string) =>
      (await prisma.message.count({ where: { id } })) > 0;

    // Not yet old enough.
    expect(await sut.purge(at("11:00:00"))).toBe(0);
    expect(await kept(done.id)).toBe(true);

    // The carrier (its queue row goes with it), and the message's queue row.
    expect(await sut.purge(at("13:00:00"))).toBe(2);
    expect(await kept(done.id)).toBe(false);
    expect(await sut.findById(device.accountId, done.id)).toBeNull();
    // What waits stays; a message stays for good.
    expect(await kept(waiting.id)).toBe(true);
    expect(await sut.findById(device.accountId, waiting.id)).not.toBeNull();
    expect(await kept(text.id)).toBe(true);
    // The reaction itself stays on its target.
    expect(
      await prisma.message_reaction.count({ where: { chat_id: done.chatId } }),
    ).toBe(1);
  });

  it("the purge never takes what still waits", async () => {
    const done = (await enqueue()).message;
    const claimed = await sut.claimNext(done.chatId, NOW, LEASE);
    await sut.markUncertain(claimed!.id, device.deviceId);
    await prisma.whatsapp_official_outbox.update({
      where: { id: done.id },
      data: { status: "READ" },
    });
    const waiting = (await enqueue()).message;
    await sut.purge(at("13:00:00"));
    expect(await sut.findById(device.accountId, done.id)).toBeNull();
    expect(await sut.findById(device.accountId, waiting.id)).not.toBeNull();
  });
});
