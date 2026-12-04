import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import type { EnqueueData } from "@modules/messaging/domain/repository/outbox-repository.interface";
import { noTestDatabase, seedDevice, type SeededDevice } from "@test/database";
import { PrismaOutboxRepository } from "./prisma-outbox.repository";

describe.skipIf(noTestDatabase)("PrismaOutboxRepository (Postgres)", () => {
  const sut = new PrismaOutboxRepository();
  const inAnHour = new Date(Date.now() + 3_600_000);
  let device: SeededDevice;

  const data = (overrides: Partial<EnqueueData> = {}): EnqueueData => ({
    deviceId: device.deviceId,
    idempotencyKey: randomUUID(),
    requestHash: "hash",
    source: "mcp",
    sentByUserId: null,
    toJid: "ana@lid",
    type: "text",
    content: { text: "oi" },
    stored: { type: "text", content: { text: "oi" } },
    expiresAt: inAnHour,
    firstContact: null,
    ...overrides,
  });
  const contact = (toJid: string) =>
    sut.enqueue(
      data({
        toJid,
        firstContact: { limit: 2, since: new Date(Date.now() - 86_400_000) },
      }),
    );

  beforeEach(async () => {
    device = await seedDevice();
  });
  afterEach(() => device.remove());

  const created = async (overrides: Partial<EnqueueData> = {}) => {
    const result = await sut.enqueue(data(overrides));
    if (result.kind !== "created") throw new Error("not enqueued");
    return result.message;
  };
  const rowOf = (id: string) =>
    prisma.message.findUniqueOrThrow({ where: { id } });
  const chatOf = (jid: string) =>
    prisma.chat.findFirst({ where: { device_id: device.deviceId, jid } });

  it("saves the send as a PENDING message of its chat, with what it carries", async () => {
    const key = randomUUID();
    const before = Date.now();
    const message = await created({
      idempotencyKey: key,
      content: { text: "a\u0000b" },
      stored: { type: "text", content: { text: "a\u0000b" } },
    });
    const row = await rowOf(message.id);
    const chat = await chatOf("ana@lid");
    expect(row).toMatchObject({
      account_id: device.accountId,
      device_id: device.deviceId,
      chat_id: chat?.id,
      type: "OUTBOUND",
      status: "PENDING",
      content_type: "text",
      content: '{"text":"a\\u0000b"}',
      outgoing: '{"type":"text","text":"a\\u0000b"}',
      raw: null,
      wa_message_id: null,
      idempotency_key: key,
      request_hash: "hash",
      attempts: 0,
      is_first_contact: false,
      has_media: false,
      media_upload_id: null,
      expires_at: inAnHour,
    });
    expect(row.send_after!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(message).toMatchObject({
      chatId: chat?.id,
      toJid: "ana@lid",
      type: "text",
      status: "PENDING",
    });
  });

  it("still reads a row whose content is not JSON, or is gone", async () => {
    const key = randomUUID();
    const { id } = await created({ idempotencyKey: key });
    await prisma.message.update({
      where: { id },
      data: { outgoing: "v1.not-converted" },
    });
    const found = await sut.findByIdempotencyKey(device.deviceId, key);
    expect(found?.id).toBe(id);
    expect(found?.content).toBeNull();
    await prisma.message.update({ where: { id }, data: { outgoing: null } });
    expect(
      (await sut.findByIdempotencyKey(device.deviceId, key))?.content,
    ).toBeNull();
  });

  it("marks a first contact, and the quote and the upload of a send", async () => {
    const quoted = await created();
    const upload = await prisma.media_upload.create({
      data: {
        account_id: device.accountId,
        mime_type: "image/jpeg",
        size_bytes: 3,
        storage_key: `uploads/${randomUUID()}`,
      },
    });
    const { id } = await created({
      type: "image",
      content: { media: "https://files.test/a.jpg" } as never,
      stored: { type: "image", content: { media: {} } },
      replyToMessageId: quoted.id,
      mediaUploadId: upload.id,
      firstContact: { limit: 5, since: new Date(Date.now() - 86_400_000) },
    });
    expect(await rowOf(id)).toMatchObject({
      is_first_contact: true,
      reply_to_message_id: quoted.id,
      has_media: true,
      media_upload_id: upload.id,
      content_type: "image",
    });
    // The trigger made the file's row, from the upload.
    expect(
      await prisma.message_media.findUniqueOrThrow({
        where: { message_id: id },
      }),
    ).toMatchObject({ upload_id: upload.id });
    expect(
      await prisma.message_media.count({ where: { message_id: quoted.id } }),
    ).toBe(0);
  });

  it("simultaneous first contacts never pass the limit", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => contact(`${i}@lid`)),
    );
    const kinds = results.map(({ kind }) => kind);
    expect(kinds.filter((kind) => kind === "created")).toHaveLength(2);
    expect(kinds.filter((kind) => kind === "first-contact-limit")).toHaveLength(
      6,
    );
  });

  it("counts people of the last day, and not what never left", async () => {
    await contact("old@lid");
    await contact("failed@lid");
    await prisma.message.updateMany({
      where: { chat: { jid: "old@lid" }, device_id: device.deviceId },
      data: { created_at: new Date(Date.now() - 2 * 86_400_000) },
    });
    await prisma.message.updateMany({
      where: { chat: { jid: "failed@lid" }, device_id: device.deviceId },
      data: { status: "FAILED" },
    });
    expect((await contact("1@lid")).kind).toBe("created");
    expect((await contact("1@lid")).kind).toBe("created"); // the same person
    expect((await contact("2@lid")).kind).toBe("created");
    expect((await contact("3@lid")).kind).toBe("first-contact-limit");
  });

  it("counts a first contact that failed after WhatsApp saw it", async () => {
    await contact("a@lid");
    await contact("b@lid");
    await prisma.message.updateMany({
      where: { chat: { jid: "a@lid" }, device_id: device.deviceId },
      data: { status: "FAILED", wa_message_id: "3EB0A" },
    });
    expect((await contact("c@lid")).kind).toBe("first-contact-limit");
  });

  it("the same key, at the same time, creates one message", async () => {
    const request = data();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => sut.enqueue(request)),
    );
    expect(results.filter(({ kind }) => kind === "created")).toHaveLength(1);
    expect(
      new Set(results.map((r) => ("message" in r ? r.message.id : ""))).size,
    ).toBe(1);
    expect(
      await prisma.message.count({ where: { device_id: device.deviceId } }),
    ).toBe(1);
  });

  it("saves which user sent it from the dashboard", async () => {
    const sent = async (overrides: Partial<EnqueueData>) => {
      const { id } = await created(overrides);
      return prisma.message.findUniqueOrThrow({
        where: { id },
        select: { source: true, sent_by_user_id: true },
      });
    };
    expect(await sent({ source: "dashboard", sentByUserId: "user-1" })).toEqual(
      { source: "dashboard", sent_by_user_id: "user-1" },
    );
    expect(await sent({})).toEqual({ source: "mcp", sent_by_user_id: null });
  });

  describe("finding a send", () => {
    it("by its id, only in its account", async () => {
      const { id } = await created();
      expect((await sut.findById(device.accountId, id))?.id).toBe(id);
      expect(await sut.findById(randomUUID(), id)).toBeNull();
    });

    it("never a message that nobody queued, or that came", async () => {
      const { chatId } = await created();
      const row = (type: "OUTBOUND" | "INBOUND") =>
        prisma.message.create({
          data: {
            account_id: device.accountId,
            device_id: device.deviceId,
            chat_id: chatId,
            type,
            content_type: "text",
            content: "{}",
            wa_message_id: randomUUID(),
            ...(type === "OUTBOUND" && {
              source: "phone" as const,
              status: "SERVER_ACK" as const,
            }),
            occurred_at: new Date(),
          },
        });
      for (const type of ["OUTBOUND", "INBOUND"] as const) {
        const { id } = await row(type);
        expect(await sut.findById(device.accountId, id)).toBeNull();
        expect(
          await sut.findQueued(device.accountId, device.deviceId, id),
        ).toBeNull();
      }
    });

    it("with what it carried, to send it again", async () => {
      const quoted = await created();
      const { id } = await created({
        content: { text: "oi", quotedMessageId: quoted.id } as never,
        stored: { type: "text", content: { text: "oi" } },
        replyToMessageId: quoted.id,
      });
      const found = await sut.findQueued(device.accountId, device.deviceId, id);
      expect(found).toMatchObject({
        stored: { type: "text", content: { text: "oi" } },
        replyToMessageId: quoted.id,
        mediaUploadId: null,
      });
      expect(found?.message).toMatchObject({
        id,
        toJid: "ana@lid",
        type: "text",
        content: { text: "oi", quotedMessageId: quoted.id },
      });
      expect(
        await sut.findQueued(randomUUID(), device.deviceId, id),
      ).toBeNull();
      expect(
        await sut.findQueued(device.accountId, randomUUID(), id),
      ).toBeNull();
    });
  });

  describe("the chat of a send (AC-5.4: the Sandbox's send is in the inbox)", () => {
    it("is created when the send is queued, before the connector sends it", async () => {
      await sut.enqueue(
        data({
          toJid: "5511988887777@s.whatsapp.net",
          phone: "5511988887777",
          source: "dashboard",
        }),
      );

      const chat = await chatOf("5511988887777@s.whatsapp.net");
      expect(chat).toMatchObject({
        account_id: device.accountId,
        phone: "5511988887777",
        is_group: false,
        deleted_at: null,
      });
      expect(chat?.last_message_at).not.toBeNull();
    });

    it("brings back a deleted chat and moves it up", async () => {
      const old = new Date("2026-01-01T00:00:00.000Z");
      const chat = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "ana@lid",
          phone: "5511900000000",
          last_message_at: old,
          deleted_at: old,
        },
      });

      await sut.enqueue(data());

      const after = await prisma.chat.findUniqueOrThrow({
        where: { id: chat.id },
      });
      expect(after.deleted_at).toBeNull();
      expect(after.last_message_at!.getTime()).toBeGreaterThan(old.getTime());
      expect(after.phone).toBe("5511900000000");
    });

    it("creates the chat of a group too: its message is a row from the send on", async () => {
      const { chatId } = await created({ toJid: "1-2@g.us" });
      expect(await chatOf("1-2@g.us")).toMatchObject({
        id: chatId,
        is_group: true,
      });
    });

    it("shows the send as the last message of its chat", async () => {
      const { chatId } = await created({
        content: { text: "oi" },
        stored: { type: "text", content: { text: "oi" } },
      });
      const chat = await prisma.chat.findUniqueOrThrow({
        where: { id: chatId },
      });
      expect(chat.last_message).toMatchObject({ id: expect.any(String) });
    });

    it("refuses a device that is not a QR code one", async () => {
      await expect(
        sut.enqueue(data({ deviceId: randomUUID() })),
      ).rejects.toMatchObject({ code: "CHAT_NOT_FOUND" });
    });
  });

  describe("a reaction and a delete for everyone", () => {
    const carrier = (type: "reaction" | "revoke", toJid: string) =>
      data({
        toJid,
        type,
        content:
          type === "reaction"
            ? { emoji: "👍", targetMessageId: "m" }
            : ({ targetMessageId: "m" } as never),
        stored: { type, content: {} },
      });

    it.each(["reaction", "revoke"] as const)(
      "a %s needs its chat, and creates none",
      async (type) => {
        await expect(
          sut.enqueue(carrier(type, "bia@lid")),
        ).rejects.toMatchObject({ code: "CHAT_NOT_FOUND" });
        expect(await chatOf("bia@lid")).toBeNull();
      },
    );

    it.each(["reaction", "revoke"] as const)(
      "a %s neither moves its chat, nor brings it back, nor is its preview",
      async (type) => {
        const old = new Date("2026-01-01T00:00:00.000Z");
        const { chatId } = await created();
        await prisma.chat.update({
          where: { id: chatId },
          data: { last_message_at: old, deleted_at: old },
        });
        const before = await prisma.chat.findUniqueOrThrow({
          where: { id: chatId },
        });

        const result = await sut.enqueue(carrier(type, "ana@lid"));
        if (result.kind !== "created") throw new Error("not enqueued");

        expect(await rowOf(result.message.id)).toMatchObject({
          chat_id: chatId,
          content_type: type,
          status: "PENDING",
        });
        expect(result.message.type).toBe(type);
        const after = await prisma.chat.findUniqueOrThrow({
          where: { id: chatId },
        });
        expect(after.last_message_at).toEqual(old);
        expect(after.deleted_at).toEqual(old);
        expect(after.last_message).toEqual(before.last_message);
        expect(before.last_message).not.toBeNull();
      },
    );
  });

  describe("openChat (Nova conversa)", () => {
    const NOW = new Date("2026-12-03T12:00:00.000Z");

    it("creates the chat with no place in the inbox, and finds it again", async () => {
      const id = await sut.openChat({
        deviceId: device.deviceId,
        jid: "5511988887777@s.whatsapp.net",
        phone: "5511988887777",
      });
      expect(id).not.toBeNull();
      const chat = await prisma.chat.findUniqueOrThrow({ where: { id: id! } });
      // Nothing was said: the inbox lists it at its first message.
      expect(chat).toMatchObject({ last_message_at: null, deleted_at: null });

      expect(
        await sut.openChat({
          deviceId: device.deviceId,
          jid: "5511988887777@s.whatsapp.net",
          phone: null,
        }),
      ).toBe(id);
      expect(
        (await prisma.chat.findUniqueOrThrow({ where: { id: id! } }))
          .last_message_at,
      ).toBeNull();
    });

    it("never moves a chat that has its place", async () => {
      const chat = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "bia@lid",
          last_message_at: NOW,
        },
      });
      await sut.openChat({
        deviceId: device.deviceId,
        jid: "bia@lid",
        phone: null,
      });
      expect(
        (await prisma.chat.findUniqueOrThrow({ where: { id: chat.id } }))
          .last_message_at,
      ).toEqual(NOW);
    });

    it("brings back a deleted chat", async () => {
      const chat = await prisma.chat.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          jid: "ana@lid",
          last_message_at: NOW,
          deleted_at: NOW,
        },
      });
      expect(
        await sut.openChat({
          deviceId: device.deviceId,
          jid: "ana@lid",
          phone: null,
        }),
      ).toBe(chat.id);
      expect(
        await prisma.chat.findUniqueOrThrow({ where: { id: chat.id } }),
      ).toMatchObject({ deleted_at: null, last_message_at: NOW });
    });

    it("is null for a device that is not a QR code one", async () => {
      expect(
        await sut.openChat({
          deviceId: randomUUID(),
          jid: "ana@lid",
          phone: null,
        }),
      ).toBeNull();
    });
  });
});
