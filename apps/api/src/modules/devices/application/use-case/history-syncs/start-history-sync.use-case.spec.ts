import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { InMemoryHistorySyncsRepository } from "@modules/devices/test/in-memory-history-syncs.repository";
import { HISTORY_SYNC_QUEUE } from "@modules/devices/domain/value-object/history-sync";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockQueueProvider } from "@test/mocks";
import { PAIRING_IDLE_MS } from "./pairing-idle";
import { StartHistorySyncUseCase } from "./start-history-sync.use-case";

describe("StartHistorySyncUseCase", () => {
  const setup = () => {
    const devices = new InMemoryDevicesRepository();
    const syncs = new InMemoryHistorySyncsRepository();
    const queues = mockQueueProvider();
    const sut = new StartHistorySyncUseCase(devices, syncs, queues);
    const device = devices.seed({ accountId: "acc-1", status: "CONNECTED" });
    return { devices, syncs, queues, sut, device };
  };

  it("queues an import of a connected WhatsApp Web device", async () => {
    const { syncs, queues, sut, device } = setup();
    const out = await sut.execute("acc-1", device.id);
    expect(out).toMatchObject({
      deviceId: device.id,
      trigger: "MANUAL",
      status: "QUEUED",
    });
    expect(syncs.get(out.id)?.accountId).toBe("acc-1");
    expect(queues.announce).toHaveBeenCalledWith(HISTORY_SYNC_QUEUE, {
      syncId: out.id,
    });
  });

  it("returns the active one instead of starting a second", async () => {
    const { syncs, queues, sut, device } = setup();
    const running = syncs.seed({
      accountId: "acc-1",
      deviceId: device.id,
      status: "RUNNING",
    });
    const out = await sut.execute("acc-1", device.id);
    expect(out.id).toBe(running.id);
    expect(queues.announce).not.toHaveBeenCalled();
    expect(syncs.rows.size).toBe(1);
  });

  it("closes a pairing import the phone stopped feeding, then starts", async () => {
    const { syncs, sut, device } = setup();
    const idle = syncs.seed({
      accountId: "acc-1",
      deviceId: device.id,
      trigger: "PAIRING",
      status: "RUNNING",
      updatedAt: new Date(Date.now() - PAIRING_IDLE_MS - 1000),
    });
    const out = await sut.execute("acc-1", device.id);
    expect(out.id).not.toBe(idle.id);
    expect(syncs.get(idle.id)?.status).toBe("DONE");
  });

  it("answers the winner when another start created one meanwhile", async () => {
    const { syncs, sut, device } = setup();
    const winner = syncs.seed({ accountId: "acc-1", deviceId: device.id });
    vi.spyOn(syncs, "findActive").mockResolvedValueOnce(null);
    const out = await sut.execute("acc-1", device.id);
    expect(out.id).toBe(winner.id);
  });

  it("refuses a device that is not connected", async () => {
    const { devices, sut } = setup();
    const offline = devices.seed({
      accountId: "acc-1",
      status: "DISCONNECTED",
    });
    await expect(sut.execute("acc-1", offline.id)).rejects.toMatchObject({
      code: ErrorCodes.HISTORY_SYNC_UNAVAILABLE,
    });
  });

  it("refuses an official or Instagram device", async () => {
    const { devices, sut } = setup();
    const official = devices.seedOfficial({ accountId: "acc-1" });
    await expect(sut.execute("acc-1", official.id)).rejects.toMatchObject({
      code: ErrorCodes.HISTORY_SYNC_UNAVAILABLE,
    });
  });

  it("does not find another account's device (R3)", async () => {
    const { sut, device } = setup();
    await expect(sut.execute("acc-2", device.id)).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
  });
});
