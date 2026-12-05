import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase, seedDevice, type SeededDevice } from "@test/database";
import { PrismaHistorySyncsRepository } from "./prisma-history-syncs.repository";

describe.skipIf(noTestDatabase)(
  "PrismaHistorySyncsRepository (Postgres)",
  () => {
    const sut = new PrismaHistorySyncsRepository();
    const now = new Date();
    const idleSince = new Date(now.getTime() - 60_000);
    let device: SeededDevice;
    let other: SeededDevice;

    /** What the connector writes while the phone feeds the pairing import. */
    const pairing = (
      of: SeededDevice,
      data: { open: boolean; percent: number | null; at?: Date },
    ) =>
      prisma.device_whatsapp.update({
        where: { device_id: of.deviceId },
        data: {
          sync_history: data.open,
          history_progress: data.percent,
          history_progress_at: data.percent === null ? null : (data.at ?? now),
        },
      });
    const syncHistoryOf = async (of: SeededDevice) =>
      (
        await prisma.device_whatsapp.findUniqueOrThrow({
          where: { device_id: of.deviceId },
        })
      ).sync_history;

    beforeEach(async () => {
      [device, other] = await Promise.all([seedDevice(), seedDevice()]);
    });
    afterEach(async () => {
      await Promise.all([device.remove(), other.remove()]);
    });

    it("tells where the pairing import is, by the device's id", async () => {
      expect(
        await sut.listPairing(device.accountId, idleSince, { active: false }),
      ).toEqual([]);
      await pairing(device, { open: true, percent: 40 });
      const [sync] = await sut.listPairing(device.accountId, idleSince, {
        active: true,
      });
      expect(sync!.toJSON()).toMatchObject({
        id: device.deviceId,
        deviceId: device.deviceId,
        trigger: "PAIRING",
        status: "RUNNING",
        done: 40,
        total: 100,
        finishedAt: null,
      });
    });

    it("is over at 100, or when the phone went quiet", async () => {
      await pairing(device, { open: false, percent: 100 });
      await pairing(other, {
        open: true,
        percent: 70,
        at: new Date(idleSince.getTime() - 1),
      });
      for (const of of [device, other]) {
        expect(
          await sut.listPairing(of.accountId, idleSince, { active: true }),
        ).toEqual([]);
        const [ended] = await sut.listPairing(of.accountId, idleSince, {
          active: false,
        });
        expect(ended!.status).toBe("DONE");
      }
    });

    it("stops the pairing import of a device of the account only (R1)", async () => {
      await pairing(device, { open: true, percent: 40 });
      expect(
        await sut.stopPairing(other.accountId, device.deviceId, idleSince),
      ).toBeNull();
      expect(await syncHistoryOf(device)).toBe(true);

      const stopped = await sut.stopPairing(
        device.accountId,
        device.deviceId,
        idleSince,
      );
      expect(stopped?.toJSON()).toMatchObject({
        status: "CANCELED",
        done: 40,
      });
      expect(await syncHistoryOf(device)).toBe(false);
      expect(
        await sut.listPairing(device.accountId, idleSince, { active: true }),
      ).toEqual([]);
      // Again: as it ended.
      expect(
        (await sut.stopPairing(device.accountId, device.deviceId, idleSince))
          ?.status,
      ).toBe("CANCELED");
    });

    it("turns off one that never reported, and shows nothing of it", async () => {
      await pairing(device, { open: true, percent: null });
      expect(
        await sut.stopPairing(device.accountId, device.deviceId, idleSince),
      ).toBeNull();
      expect(await syncHistoryOf(device)).toBe(false);
      expect(
        await sut.stopPairing(device.accountId, randomUUID(), idleSince),
      ).toBeNull();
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
