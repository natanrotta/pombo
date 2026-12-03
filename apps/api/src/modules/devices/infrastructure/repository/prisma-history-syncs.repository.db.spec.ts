import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase, seedDevice, type SeededDevice } from "@test/database";
import { PrismaHistorySyncsRepository } from "./prisma-history-syncs.repository";

describe.skipIf(noTestDatabase)(
  "PrismaHistorySyncsRepository (Postgres)",
  () => {
    const sut = new PrismaHistorySyncsRepository();
    let device: SeededDevice;
    let other: SeededDevice;

    beforeEach(async () => {
      [device, other] = await Promise.all([seedDevice(), seedDevice()]);
    });
    afterEach(async () => {
      await Promise.all([device.remove(), other.remove()]);
    });

    it("keeps one active import per device, also against a concurrent start", async () => {
      const results = await Promise.all([
        sut.createManual(device.accountId, device.deviceId),
        sut.createManual(device.accountId, device.deviceId),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      const active = await sut.findActive(device.accountId, device.deviceId);
      expect(active?.status).toBe("QUEUED");

      // Once it ended, the device has room for another.
      await sut.finishInternal(active!.id, "DONE", null, new Date());
      expect(
        await sut.createManual(device.accountId, device.deviceId),
      ).not.toBeNull();
    });

    it("scopes every request-driven read and the cancel by account (R1)", async () => {
      const sync = await sut.createManual(device.accountId, device.deviceId);
      expect(await sut.findActive(other.accountId, device.deviceId)).toBeNull();
      expect(await sut.findById(other.accountId, sync!.id)).toBeNull();
      expect(await sut.list(other.accountId, { active: false })).toEqual([]);
      expect(
        await sut.cancel(other.accountId, sync!.id, new Date()),
      ).toBeNull();
      expect((await sut.findInternal(sync!.id))?.status).toBe("QUEUED");

      const canceled = await sut.cancel(device.accountId, sync!.id, new Date());
      expect(canceled?.status).toBe("CANCELED");
      expect(await sut.list(device.accountId, { active: true })).toEqual([]);
      expect(
        (await sut.list(device.accountId, { active: false })).map((s) => s.id),
      ).toEqual([sync!.id]);
    });

    it("moves only while active, and stops once canceled", async () => {
      const sync = await sut.createManual(device.accountId, device.deviceId);
      const id = sync!.id;
      expect(await sut.progressInternal(id, { done: 1, total: 2 })).toBe(false);
      expect(await sut.startInternal(id, new Date())).toBe(true);
      expect(await sut.progressInternal(id, { done: 1, total: 2 })).toBe(true);
      expect(await sut.stateInternal(id)).toBe("pending");
      await sut.cancel(device.accountId, id, new Date());
      expect(await sut.progressInternal(id, { done: 2, total: 2 })).toBe(false);
      expect(await sut.finishInternal(id, "DONE", null, new Date())).toBe(
        false,
      );
      expect(await sut.reopenInternal(id)).toBe(false);
      expect(await sut.stateInternal(id)).toBe("done");
      const row = await sut.findInternal(id);
      expect(row).toMatchObject({ status: "CANCELED", done: 1, total: 2 });
    });

    it("claims the active manual imports once per interval, never a pairing one", async () => {
      const manual = await sut.createManual(device.accountId, device.deviceId);
      await prisma.history_sync.create({
        data: {
          account_id: other.accountId,
          device_id: other.deviceId,
          trigger: "PAIRING",
          status: "RUNNING",
        },
      });
      const now = new Date();
      const claimed = await sut.claimPendingInternal(new Date(0), now, 100);
      expect(claimed.map((c) => c.syncId)).toContain(manual!.id);
      const again = await sut.claimPendingInternal(new Date(0), now, 100);
      expect(again.map((c) => c.syncId)).not.toContain(manual!.id);
    });

    it("closes only an idle pairing import", async () => {
      const pairing = await prisma.history_sync.create({
        data: {
          account_id: device.accountId,
          device_id: device.deviceId,
          trigger: "PAIRING",
          status: "RUNNING",
        },
      });
      const now = new Date();
      expect(
        await sut.closeIdlePairing(
          device.accountId,
          device.deviceId,
          new Date(now.getTime() - 60_000),
          now,
        ),
      ).toBe(false);
      expect(
        await sut.closeIdlePairing(
          device.accountId,
          device.deviceId,
          new Date(now.getTime() + 60_000),
          now,
        ),
      ).toBe(true);
      expect((await sut.findInternal(pairing.id))?.status).toBe("DONE");
    });

    it("fails an import with its dead letter", async () => {
      const sync = await sut.createManual(device.accountId, device.deviceId);
      const failure = {
        queue: "history-sync",
        jobId: "j",
        key: sync!.id,
        data: { syncId: sync!.id },
        work: { syncId: sync!.id },
        errorKind: "Error",
        errorMessage: "boom",
        attempts: 3,
        failedAt: new Date(),
      };
      await sut.failInternal(failure);
      expect((await sut.findInternal(sync!.id))?.status).toBe("FAILED");
      expect(await sut.stateInternal(sync!.id)).toBe("failed");
      await prisma.queue_dead_letter.deleteMany({
        where: { queue: "history-sync", job_id: sync!.id },
      });
    });

    it("lists the chats that have a message to start from, in a stable order", async () => {
      const chat = (jid: string) =>
        prisma.chat.create({
          data: {
            account_id: device.accountId,
            device_id: device.deviceId,
            jid,
          },
        });
      const [empty, withMessage, second] = await Promise.all([
        chat("1@lid"),
        chat("2@lid"),
        chat("3@lid"),
      ]);
      for (const target of [withMessage, second]) {
        await prisma.message.create({
          data: {
            account_id: device.accountId,
            device_id: device.deviceId,
            chat_id: target.id,
            type: "INBOUND",
            content_type: "text",
            content: JSON.stringify({ text: "oi" }),
            raw: "raw",
            wa_message_id: randomUUID(),
            occurred_at: new Date(),
          },
        });
      }
      const chats = await sut.listChatsInternal(device.deviceId);
      expect(chats.map((c) => c.id)).toEqual(
        [withMessage.id, second.id].sort(),
      );
      expect(chats.map((c) => c.id)).not.toContain(empty.id);
    });
  },
);
