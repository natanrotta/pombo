import type { DeviceWebhooks } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import type { WebhookEvent } from "@modules/webhooks/domain/entity/webhook-event";
import { noTestDatabase, seedDevice } from "@test/database";
import { fakeContentCipher } from "@test/mocks";
import { PrismaWebhookDeliveriesRepository } from "./prisma-webhook-deliveries.repository";

describe.skipIf(noTestDatabase)(
  "PrismaWebhookDeliveriesRepository (Postgres)",
  () => {
    const sut = new PrismaWebhookDeliveriesRepository(fakeContentCipher());
    const lease = () => new Date(Date.now() + 60_000);
    let device: Awaited<ReturnType<typeof seedDevice>>;

    const delivery = (
      seq: number,
      hook: keyof DeviceWebhooks = "onMessageStatus",
      type: WebhookEvent["type"] = "message.status",
      notBefore = new Date(),
    ) => ({
      hook,
      notBefore,
      event: {
        eventId: `evt_${device.deviceId}_${seq}`,
        type,
        deviceId: device.deviceId,
        seq,
        timestamp: "2025-01-01T00:00:00.000Z",
        data: { messageId: "m", status: "READ", reason: null },
      } as WebhookEvent,
    });
    const fanOut = (
      fromSeq: number,
      toSeq: number,
      deliveries: ReturnType<typeof delivery>[] = [],
      cancelDisconnectsBefore: number | null = null,
    ) =>
      sut.fanOut({
        deviceId: device.deviceId,
        fromSeq,
        toSeq,
        deliveries,
        cancelDisconnectsBefore,
      });
    /** Other tests may leave work for other devices. */
    const claim = async () =>
      (await sut.claimDue(100, lease())).filter(
        ({ deviceId }) => deviceId === device.deviceId,
      );
    const seqs = (claimed: { event: WebhookEvent | null }[]) =>
      claimed.map(({ event }) => event?.seq).sort();

    beforeEach(async () => {
      device = await seedDevice();
      await prisma.device_event_stream.create({
        data: { device_id: device.deviceId, last_seq: 10 },
      });
    });
    afterEach(() => device.remove());

    it("fans each event out once, even with two processes", async () => {
      const results = await Promise.all([
        fanOut(0, 1, [delivery(1)]),
        fanOut(0, 1, [delivery(1)]),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(seqs(await claim())).toEqual([1]);
    });

    it("delivers each URL in order, and one URL does not hold another", async () => {
      await fanOut(0, 3, [
        delivery(1),
        delivery(2),
        delivery(3, "onReceive", "message.received"),
      ]);
      const first = await claim();
      expect(seqs(first)).toEqual([1, 3]);
      expect(await claim()).toEqual([]); // leased, and 2 waits for 1

      await sut.markDelivered(first.find((d) => d.event?.seq === 1)!.id, 200);
      expect(seqs(await claim())).toEqual([2]);
    });

    it("two processes never claim the same delivery", async () => {
      await fanOut(0, 1, [delivery(1)]);
      const [a, b] = await Promise.all([claim(), claim()]);
      expect(a.length + b.length).toBe(1);
    });

    it("a dead delivery frees the next one, and can be resent by its owner only", async () => {
      await fanOut(0, 2, [delivery(1), delivery(2)]);
      const [first] = await claim();
      await sut.markFailed(first!.id, {
        statusCode: 400,
        error: "http_error",
        retryAt: null,
      });
      expect(seqs(await claim())).toEqual([2]);

      expect(await sut.resend("another", device.deviceId, first!.id)).toBe(
        false,
      );
      const [dead] = await sut.listDead(device.accountId, device.deviceId, 10);
      expect(dead?.id).toBe(first!.id);
      expect(
        await sut.resend(device.accountId, device.deviceId, first!.id),
      ).toBe(true);
      const [again] = await claim();
      expect([again?.id, again?.attempts]).toEqual([first!.id, 1]);
    });

    it("a reconnection cancels only the older drops that nobody saw", async () => {
      const later = new Date(Date.now() + 30_000);
      const drop = (seq: number, notBefore: Date) =>
        delivery(seq, "onDisconnect", "device.disconnected", notBefore);
      await fanOut(0, 1, [drop(1, new Date())]);
      await claim(); // this one is on its way
      await fanOut(1, 2, [drop(2, later)]);
      await fanOut(2, 4, [drop(4, later)], 3);

      const left = await prisma.webhook_delivery.findMany({
        where: { device_id: device.deviceId },
        orderBy: { event_seq: "asc" },
      });
      expect(left.map((row) => row.event_seq)).toEqual([1, 4]);
    });

    it("the streams take turns, and a failure also counts as one", async () => {
      const other = await seedDevice();
      try {
        await prisma.device_event_stream.create({
          data: { device_id: other.deviceId, last_seq: 10 },
        });
        await fanOut(0, 1);
        const order = (await sut.findPendingStreams(1000)).map(
          ({ deviceId }) => deviceId,
        );
        expect(order.indexOf(other.deviceId)).toBeGreaterThanOrEqual(0);
        expect(order.indexOf(other.deviceId)).toBeLessThan(
          order.indexOf(device.deviceId),
        );

        await sut.postponeStream(other.deviceId);
        const next = (await sut.findPendingStreams(1000)).map(
          ({ deviceId }) => deviceId,
        );
        expect(next.indexOf(device.deviceId)).toBeLessThan(
          next.indexOf(other.deviceId),
        );
      } finally {
        await other.remove();
      }
    });
  },
);
