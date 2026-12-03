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

  it("keeps the content in clear, and still reads a row that is not JSON", async () => {
    const key = randomUUID();
    await sut.enqueue(
      data({ idempotencyKey: key, content: { text: "a\u0000b" } }),
    );
    const where = {
      device_id_idempotency_key: {
        device_id: device.deviceId,
        idempotency_key: key,
      },
    };
    const row = await prisma.outbox_message.findUniqueOrThrow({ where });
    expect(row.content).toBe('{"text":"a\\u0000b"}');
    expect(row.status).toBe("PENDING");

    await prisma.outbox_message.update({
      where,
      data: { content: "v1.not-converted" },
    });
    expect((await sut.findByIdempotencyKey(device.deviceId, key))?.id).toBe(
      row.id,
    );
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
    await prisma.outbox_message.updateMany({
      where: { to_jid: "old@lid", device_id: device.deviceId },
      data: { created_at: new Date(Date.now() - 2 * 86_400_000) },
    });
    await prisma.outbox_message.updateMany({
      where: { to_jid: "failed@lid", device_id: device.deviceId },
      data: { status: "FAILED" },
    });
    expect((await contact("1@lid")).kind).toBe("created");
    expect((await contact("1@lid")).kind).toBe("created"); // the same person
    expect((await contact("2@lid")).kind).toBe("created");
    expect((await contact("3@lid")).kind).toBe("first-contact-limit");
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
  });

  it("saves which user sent it from the dashboard", async () => {
    const sent = async (overrides: Partial<EnqueueData>) => {
      const result = await sut.enqueue(data(overrides));
      return prisma.outbox_message.findUniqueOrThrow({
        where: { id: "message" in result ? result.message.id : "" },
        select: { source: true, sent_by_user_id: true },
      });
    };
    expect(await sent({ source: "dashboard", sentByUserId: "user-1" })).toEqual(
      { source: "dashboard", sent_by_user_id: "user-1" },
    );
    expect(await sent({})).toEqual({ source: "mcp", sent_by_user_id: null });
  });

  it("purges what is old and settled, never what is still in the queue", async () => {
    await sut.enqueue(data());
    const sent = await sut.enqueue(data({ toJid: "b@lid" }));
    await prisma.outbox_message.update({
      where: { id: "message" in sent ? sent.message.id : "" },
      data: { status: "READ" },
    });
    await prisma.outbox_message.updateMany({
      where: { device_id: device.deviceId },
      data: { created_at: new Date("2020-01-01") },
    });
    await sut.purge(new Date("2021-01-01"));
    const left = await prisma.outbox_message.findMany({
      where: { device_id: device.deviceId },
    });
    expect(left.map(({ status }) => status)).toEqual(["PENDING"]);
  });

  describe("the message the connector writes for a send", () => {
    let chatId: string;

    beforeEach(async () => {
      chatId = (
        await prisma.chat.create({
          data: {
            account_id: device.accountId,
            device_id: device.deviceId,
            jid: "ana@lid",
          },
        })
      ).id;
    });

    /** What the connector does: it names the send, then writes it. */
    const deliver = async (outboxId: string | null, type = "OUTBOUND") => {
      const waMessageId = randomUUID();
      if (outboxId) {
        await prisma.outbox_message.update({
          where: { id: outboxId },
          data: { wa_message_id: waMessageId },
        });
      }
      return prisma.message.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          chat_id: chatId,
          type: type as "OUTBOUND" | "INBOUND",
          content_type: "image",
          content: JSON.stringify({ media: {} }),
          raw: "{}",
          has_media: true,
          media_mime_type: "image/jpeg",
          wa_message_id: waMessageId,
          occurred_at: new Date(),
        },
      });
    };
    const enqueued = async (overrides: Partial<EnqueueData> = {}) => {
      const result = await sut.enqueue(data({ type: "image", ...overrides }));
      if (!("message" in result)) throw new Error("not enqueued");
      return result.message.id;
    };
    const uploadOf = async (messageId: string) =>
      (
        await prisma.message_media.findUniqueOrThrow({
          where: { message_id: messageId },
        })
      ).upload_id;

    it("is found from the send, only by its account", async () => {
      const id = await enqueued();
      expect(await sut.findStored(device.accountId, id)).toBeNull();
      const message = await deliver(id);
      expect(await sut.findStored(device.accountId, id)).toEqual({
        messageId: message.id,
        chatId,
      });
      expect(await sut.findStored(randomUUID(), id)).toBeNull();
    });

    it("takes the upload of its send, and nothing else does", async () => {
      const withUpload = await enqueued({ mediaUploadId: "upload-1" });
      const plain = await enqueued();
      expect(await uploadOf((await deliver(withUpload)).id)).toBe("upload-1");
      expect(await uploadOf((await deliver(plain)).id)).toBeNull();
      // Sent from the phone: there is no send.
      expect(await uploadOf((await deliver(null)).id)).toBeNull();
      expect(await uploadOf((await deliver(null, "INBOUND")).id)).toBeNull();
    });
  });
});
