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
    status: "PENDING",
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
  const events = () =>
    prisma.device_event.findMany({
      where: { device_id: device.deviceId },
      orderBy: { seq: "asc" },
    });

  beforeEach(async () => {
    device = await seedDevice();
  });
  afterEach(() => device.remove());

  it("keeps the content in clear, and reads null from what is not JSON", async () => {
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
    const readText = async () => {
      const message = await sut.findByIdempotencyKey(device.deviceId, key);
      return message!.toReview({ jid: "ana@lid", name: null, phone: null })
        .text;
    };
    const row = await prisma.outbox_message.findUniqueOrThrow({ where });
    expect(row.content).toBe('{"text":"a\\u0000b"}');
    expect(await readText()).toBe("a\u0000b");

    await prisma.outbox_message.update({
      where,
      data: { content: "v1.not-converted" },
    });
    expect(await readText()).toBeNull();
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

  it("of two simultaneous decisions one wins, and only it makes an event", async () => {
    const held = await sut.enqueue(data({ status: "HELD" }));
    const id = "message" in held ? held.message.id : "";
    const decide = (status: "PENDING" | "FAILED") =>
      sut.transition(device.accountId, id, ["HELD"], {
        status,
        failureReason: status === "FAILED" ? "rejected" : null,
      });

    const won = await Promise.all([decide("FAILED"), decide("PENDING")]);

    expect(won.filter(Boolean)).toHaveLength(1);
    const [event, ...others] = await events();
    expect(others).toEqual([]);
    expect(event).toMatchObject({
      seq: 1,
      type: "message.status",
      payload: won[0]
        ? { outboxId: id, status: "FAILED", reason: "rejected" }
        : { outboxId: id, status: "PENDING" },
    });
  });

  it("concurrent decisions leave no gap in the event log", async () => {
    const ids = await Promise.all(
      Array.from({ length: 10 }, async (_, i) => {
        const held = await sut.enqueue(
          data({ status: "HELD", toJid: `${i}@lid` }),
        );
        return "message" in held ? held.message.id : "";
      }),
    );
    await Promise.all(
      ids.map((id) =>
        sut.transition(device.accountId, id, ["HELD"], {
          status: "PENDING",
          failureReason: null,
        }),
      ),
    );
    expect((await events()).map(({ seq }) => seq)).toEqual(
      ids.map((_, i) => i + 1),
    );
  });

  it("never decides for another account", async () => {
    const held = await sut.enqueue(data({ status: "HELD" }));
    const id = "message" in held ? held.message.id : "";
    expect(
      await sut.transition("another", id, ["HELD"], {
        status: "PENDING",
        failureReason: null,
      }),
    ).toBe(false);
    expect(await events()).toEqual([]);
  });

  it("many failures do not hide what waits for a decision", async () => {
    await sut.enqueue(data({ status: "HELD" }));
    for (let i = 0; i < 3; i++) await sut.enqueue(data());
    await prisma.outbox_message.updateMany({
      where: { device_id: device.deviceId, status: "PENDING" },
      data: { status: "FAILED" },
    });
    const list = await sut.listForReview(device.accountId, 2);
    expect(list.map(({ status }) => status)).toEqual([
      "HELD",
      "FAILED",
      "FAILED",
    ]);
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
});
