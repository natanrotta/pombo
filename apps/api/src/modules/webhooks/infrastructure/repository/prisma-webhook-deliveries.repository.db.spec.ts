import type { DeviceWebhooks } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import type { WebhookEvent } from "@modules/webhooks/domain/entity/webhook-event";
import { noTestDatabase, seedDevice, type SeededDevice } from "@test/database";
import { fakeContentCipher } from "@test/mocks";
import { PrismaWebhookDeliveriesRepository } from "./prisma-webhook-deliveries.repository";

describe.skipIf(noTestDatabase)(
  "PrismaWebhookDeliveriesRepository (Postgres)",
  () => {
    const cipher = fakeContentCipher();
    const sut = new PrismaWebhookDeliveriesRepository(cipher);
    const lease = () => new Date(Date.now() + 60_000);
    let device: SeededDevice;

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
    const target = (hook: keyof DeviceWebhooks = "onMessageStatus") => ({
      deviceId: device.deviceId,
      hook,
    });
    const claim = (hook?: keyof DeviceWebhooks) =>
      sut.claimNext(target(hook), lease());
    const claimedSeq = async (hook?: keyof DeviceWebhooks) =>
      (await claim(hook))?.event?.seq;
    const minutes = (count: number) => new Date(Date.now() + count * 60_000);
    const fail = (id: string, retryAt: Date | null) =>
      sut.markFailed(id, { statusCode: 503, error: "http_error", retryAt });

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
      expect(await claimedSeq()).toBe(1);
      expect(
        await prisma.webhook_delivery.count({
          where: { device_id: device.deviceId },
        }),
      ).toBe(1);
      expect(await sut.findStream(device.deviceId)).toEqual({
        relayedSeq: 1,
        lastSeq: 10,
      });
      expect(await sut.findStream("unknown")).toBeNull();
    });

    it("moves the position only if the deliveries were saved", async () => {
      // The second one breaks the unique key of an event and a URL.
      await expect(fanOut(0, 2, [delivery(1), delivery(1)])).rejects.toThrow();
      expect((await sut.findStream(device.deviceId))!.relayedSeq).toBe(0);
      expect(await claim()).toBeNull();
      expect(await fanOut(0, 2, [delivery(1), delivery(2)])).toBe(true);
    });

    it("keeps the content sealed", async () => {
      await fanOut(0, 1, [delivery(1)]);
      const row = await prisma.webhook_delivery.findFirstOrThrow({
        where: { device_id: device.deviceId },
      });
      expect(row.payload_encrypted).toBe(
        cipher.seal(device.deviceId, JSON.stringify(delivery(1).event)),
      );
      expect((await claim())?.event).toEqual(delivery(1).event);
    });

    it("delivers each URL in order, and one URL does not hold another", async () => {
      await fanOut(0, 3, [
        delivery(1),
        delivery(2),
        delivery(3, "onReceive", "message.received"),
      ]);
      const first = await claim();
      expect(first?.event?.seq).toBe(1);
      expect(await claimedSeq("onReceive")).toBe(3);
      expect(await claim()).toBeNull(); // leased, and 2 waits for 1

      await sut.markDelivered(first!.id, 200);
      expect(await claimedSeq()).toBe(2);
    });

    it("the oldest one that waits for a retry holds back its own URL only", async () => {
      const other = await seedDevice();
      try {
        await fanOut(0, 3, [
          delivery(1),
          delivery(2),
          delivery(3, "onReceive", "message.received"),
        ]);
        await prisma.webhook_delivery.create({
          data: {
            device_id: other.deviceId,
            event_seq: 1,
            event_type: "message.status",
            hook: "onMessageStatus",
            payload_encrypted: "sealed with another key",
          },
        });
        const retryAt = minutes(1);
        await fail((await claim())!.id, retryAt);

        expect(await claim()).toBeNull();
        expect(await sut.nextAttemptAt(target())).toEqual(retryAt);
        expect(await claimedSeq("onReceive")).toBe(3);
        const elsewhere = await sut.claimNext(
          { deviceId: other.deviceId, hook: "onMessageStatus" },
          lease(),
        );
        expect(elsewhere).toMatchObject({ event: null, attempts: 1 });

        // Due again: the same one, and not the one behind it.
        await prisma.webhook_delivery.updateMany({
          where: { device_id: device.deviceId, event_seq: 1 },
          data: { next_attempt_at: minutes(-1) },
        });
        const again = await claim();
        expect([again?.event?.seq, again?.attempts]).toEqual([1, 2]);
      } finally {
        await other.remove();
      }
    });

    it("a delivery comes back only when its lease ends", async () => {
      await fanOut(0, 1, [delivery(1)]);
      const ends = new Date(Date.now() + 150);
      expect((await sut.claimNext(target(), ends))?.attempts).toBe(1);
      expect(await sut.nextAttemptAt(target())).toEqual(ends);
      expect(await claim()).toBeNull();

      await new Promise((resolve) => setTimeout(resolve, 200));
      expect((await claim())?.attempts).toBe(2);
    });

    it("many processes never claim the same delivery, or the next one too soon", async () => {
      await fanOut(0, 2, [delivery(1), delivery(2)]);
      for (const seq of [1, 2]) {
        const claims = await Promise.all(
          Array.from({ length: 8 }, () => claim()),
        );
        const [won, ...others] = claims.filter(Boolean);
        expect(won?.event?.seq).toBe(seq);
        expect(won?.attempts).toBe(1);
        expect(others).toEqual([]);
        await sut.markDelivered(won!.id, 200);
      }
      expect(await claim()).toBeNull();
      expect(await sut.nextAttemptAt(target())).toBeNull();
    });

    it("two processes deliver a whole queue once, and in order", async () => {
      const total = 10;
      await fanOut(
        0,
        total,
        Array.from({ length: total }, (_, index) => delivery(index + 1)),
      );
      const sent: number[] = [];
      const work = async () => {
        while (await sut.nextAttemptAt(target())) {
          const claimed = await claim();
          if (!claimed) continue;
          sent.push(claimed.event!.seq);
          await sut.markDelivered(claimed.id, 200);
        }
      };
      await Promise.all([work(), work(), work()]);
      expect(sent).toEqual(Array.from({ length: total }, (_, i) => i + 1));
    });

    it("a dead delivery frees the next one, and can be resent by its owner only", async () => {
      await fanOut(0, 2, [delivery(1), delivery(2)]);
      const first = await claim();
      await fail(first!.id, null);
      expect(await claimedSeq()).toBe(2);

      const resend = (accountId: string, deviceId = device.deviceId) =>
        sut.resend(accountId, deviceId, first!.id);
      expect(await resend("another")).toBeNull();
      expect(await resend(device.accountId, "another")).toBeNull();
      const [dead] = await sut.listDead(device.accountId, device.deviceId, 10);
      expect(dead?.id).toBe(first!.id);
      expect(await sut.listDead("another", device.deviceId, 10)).toEqual([]);

      expect(await resend(device.accountId)).toEqual(target());
      expect(await resend(device.accountId)).toBeNull(); // not dead any more
      const again = await claim();
      expect([again?.id, again?.attempts]).toEqual([first!.id, 1]);
    });

    it("a reconnection cancels only the older drops that nobody saw", async () => {
      const later = new Date(Date.now() + 30_000);
      const drop = (seq: number, notBefore: Date) =>
        delivery(seq, "onDisconnect", "device.disconnected", notBefore);
      await fanOut(0, 1, [drop(1, new Date())]);
      await claim("onDisconnect"); // this one is on its way
      await fanOut(1, 2, [drop(2, later)]);
      await fanOut(2, 4, [drop(4, later)], 3);

      const left = await prisma.webhook_delivery.findMany({
        where: { device_id: device.deviceId },
        orderBy: { event_seq: "asc" },
      });
      expect(left.map((row) => row.event_seq)).toEqual([1, 4]);
    });

    it("lists the URLs whose oldest one is late, the longest wait first", async () => {
      const overdue = async () =>
        // Other tests may leave work for other devices.
        (await sut.listOverdue(minutes(-1), 1000))
          .filter(({ deviceId }) => deviceId === device.deviceId)
          .map(({ hook }) => hook);

      await fanOut(0, 6, [
        delivery(1, "onMessageStatus", "message.status", minutes(-5)),
        delivery(2, "onMessageStatus", "message.status", minutes(-9)),
        delivery(3, "onReceive", "message.received", minutes(-7)),
        delivery(4, "onSend", "message.sent", minutes(0)),
        // Late, but behind one that still waits for its retry.
        delivery(5, "onAlert", "device.alert", minutes(5)),
        delivery(6, "onAlert", "device.alert", minutes(-9)),
      ]);
      expect(await overdue()).toEqual(["onReceive", "onMessageStatus"]);
      expect(await sut.listOverdue(minutes(-1), 1)).toHaveLength(1);

      const claimed = await claim("onReceive");
      expect(await overdue()).toEqual(["onMessageStatus"]);
      await sut.markDelivered(claimed!.id, 200);
      expect(await overdue()).toEqual(["onMessageStatus"]);
    });

    describe("the streams that nobody moved", () => {
      const now = () => new Date();
      const claimStreams = async (
        before: Date,
        at: Date = now(),
        limit = 1000,
      ) =>
        (await sut.claimPendingStreams(before, at, limit)).filter(
          (deviceId) => deviceId === device.deviceId,
        );
      const setRelayed = (relayed_at: Date, relayed_seq = 0) =>
        prisma.device_event_stream.update({
          where: { device_id: device.deviceId },
          data: { relayed_at, relayed_seq },
        });

      it("are claimed once per turn", async () => {
        await setRelayed(minutes(-5));
        expect(await claimStreams(minutes(-6))).toEqual([]);

        const claims = await Promise.all(
          Array.from({ length: 4 }, () => claimStreams(minutes(-1))),
        );
        expect(claims.flat()).toEqual([device.deviceId]);
        expect(await claimStreams(minutes(-1))).toEqual([]);
        // It did not move, so it comes back on the next turn.
        expect(await claimStreams(minutes(1))).toEqual([device.deviceId]);
      });

      it("the one that waits the longest goes first", async () => {
        const other = await seedDevice();
        try {
          await prisma.device_event_stream.create({
            data: {
              device_id: other.deviceId,
              last_seq: 1,
              relayed_at: new Date("2000-01-02"),
            },
          });
          await setRelayed(new Date("2000-01-01"));
          const before = new Date("2000-01-03");
          const take = () => sut.claimPendingStreams(before, now(), 1);
          expect(await take()).toEqual([device.deviceId]);
          expect(await take()).toEqual([other.deviceId]);
          expect(await take()).toEqual([]);
        } finally {
          await other.remove();
        }
      });

      it("a fan-out counts as a move, and one that is up to date never waits", async () => {
        await setRelayed(minutes(-5));
        await fanOut(0, 1);
        expect(await claimStreams(minutes(-1))).toEqual([]);

        await setRelayed(minutes(-5), 10);
        expect(await claimStreams(minutes(1))).toEqual([]);
      });

      it("never waits for who is writing an event", async () => {
        await setRelayed(minutes(-5));
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`
            SELECT 1 FROM device_event_stream
            WHERE device_id = ${device.deviceId} FOR UPDATE`;
          expect(await claimStreams(minutes(-1))).toEqual([]);
        });
        expect(await claimStreams(minutes(-1))).toEqual([device.deviceId]);
      });
    });

    it("purges what is old", async () => {
      await fanOut(0, 2, [delivery(1), delivery(2)]);
      await prisma.webhook_delivery.updateMany({
        where: { device_id: device.deviceId, event_seq: 1 },
        data: { created_at: new Date("2000-01-01") },
      });
      expect(await sut.purge(new Date("2000-01-02"))).toBeGreaterThanOrEqual(1);
      expect(await claimedSeq()).toBe(2);
    });
  },
);
