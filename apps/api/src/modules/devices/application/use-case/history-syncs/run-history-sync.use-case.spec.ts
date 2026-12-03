import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { InMemoryHistorySyncsRepository } from "@modules/devices/test/in-memory-history-syncs.repository";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  HISTORY_REQUEST_COUNT,
  HISTORY_ROUNDS_PER_CHAT,
  RunHistorySyncUseCase,
} from "./run-history-sync.use-case";

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY);

describe("RunHistorySyncUseCase", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const devices = new InMemoryDevicesRepository();
    const syncs = new InMemoryHistorySyncsRepository();
    const gateway = new FakeWhatsAppGateway();
    const sut = new RunHistorySyncUseCase(syncs, devices, gateway);
    const device = devices.seed({ accountId: "acc-1", status: "CONNECTED" });
    syncs.chats.set(device.id, [
      { id: "c-1", jid: "1@lid" },
      { id: "c-2", jid: "2@lid" },
    ]);
    const sync = syncs.seed({ accountId: "acc-1", deviceId: device.id });
    const run = async () => {
      const pending = sut.execute({ syncId: sync.id });
      pending.catch(() => undefined); // awaited below, after the timers
      await vi.runAllTimersAsync();
      await pending;
    };
    return { devices, syncs, gateway, device, sync, run };
  };

  it("asks each chat for older messages until the phone has none older", async () => {
    const { syncs, gateway, device, sync, run } = setup();
    gateway.history.set("1@lid", [
      { requested: true, oldestAt: daysAgo(1) },
      { requested: true, oldestAt: daysAgo(5) },
      { requested: true, oldestAt: daysAgo(5) },
    ]);
    gateway.history.set("2@lid", [{ requested: false, oldestAt: null }]);
    await run();
    expect(gateway.calls).toEqual([
      `requestHistory:${device.id}:1@lid:${HISTORY_REQUEST_COUNT}`,
      `requestHistory:${device.id}:1@lid:${HISTORY_REQUEST_COUNT}`,
      `requestHistory:${device.id}:1@lid:${HISTORY_REQUEST_COUNT}`,
      `requestHistory:${device.id}:2@lid:${HISTORY_REQUEST_COUNT}`,
    ]);
    expect(syncs.get(sync.id)).toMatchObject({
      status: "DONE",
      done: 2,
      total: 2,
    });
    expect(syncs.get(sync.id)?.startedAt).not.toBeNull();
  });

  it("stops a chat past 90 days, and after a bounded number of requests", async () => {
    const { gateway, run } = setup();
    gateway.history.set("1@lid", [{ requested: true, oldestAt: daysAgo(91) }]);
    let day = 0;
    gateway.onCall = (call) => {
      if (call.includes("2@lid")) {
        day += 1;
        gateway.history.set("2@lid", [
          { requested: true, oldestAt: daysAgo(day) },
        ]);
      }
    };
    await run();
    const forChat = (jid: string) =>
      gateway.calls.filter((call) => call.includes(jid)).length;
    expect(forChat("1@lid")).toBe(1);
    expect(forChat("2@lid")).toBe(HISTORY_ROUNDS_PER_CHAT);
  });

  it("goes on from `done` when a job resumes", async () => {
    const { syncs, gateway, sync, run } = setup();
    syncs.rows.set(sync.id, { ...syncs.get(sync.id)!, done: 1, total: 2 });
    await run();
    expect(gateway.calls.every((call) => call.includes("2@lid"))).toBe(true);
    expect(syncs.get(sync.id)?.status).toBe("DONE");
  });

  it("stops before the next chat once it was canceled", async () => {
    const { syncs, gateway, sync, run } = setup();
    let progress = 0;
    syncs.onProgress = (id) => {
      progress += 1;
      // The first call sets the total; the second follows the first chat.
      if (progress === 2)
        syncs.rows.set(id, { ...syncs.get(id)!, status: "CANCELED" });
    };
    await run();
    expect(gateway.calls.some((call) => call.includes("2@lid"))).toBe(false);
    expect(syncs.get(sync.id)?.status).toBe("CANCELED");
  });

  it("fails as unavailable when the device is not connected", async () => {
    const { devices, syncs, gateway, device, sync, run } = setup();
    devices.patch(device.id, { status: "DISCONNECTED" });
    await run();
    expect(gateway.calls).toEqual([]);
    expect(syncs.get(sync.id)).toMatchObject({
      status: "FAILED",
      errorCode: ErrorCodes.HISTORY_SYNC_UNAVAILABLE,
    });
  });

  it("fails as unavailable when the session drops halfway", async () => {
    const { syncs, gateway, sync, run } = setup();
    gateway.failure = new ServiceUnavailableError(
      "offline",
      undefined,
      ErrorCodes.DEVICE_OFFLINE,
    );
    await run();
    expect(syncs.get(sync.id)).toMatchObject({
      status: "FAILED",
      errorCode: ErrorCodes.HISTORY_SYNC_UNAVAILABLE,
    });
  });

  it("lets the queue retry any other error, keeping the row active", async () => {
    const { syncs, gateway, sync, run } = setup();
    gateway.failure = new Error("boom");
    await expect(run()).rejects.toThrow("boom");
    expect(syncs.get(sync.id)?.status).toBe("RUNNING");
  });

  it("does nothing for an import that ended or a pairing one", async () => {
    const { syncs, gateway, device, sync, run } = setup();
    syncs.rows.set(sync.id, { ...syncs.get(sync.id)!, status: "CANCELED" });
    await run();
    const pairing = syncs.seed({ deviceId: device.id, trigger: "PAIRING" });
    await new RunHistorySyncUseCase(
      syncs,
      new InMemoryDevicesRepository(),
      gateway,
    ).execute({ syncId: pairing.id });
    expect(gateway.calls).toEqual([]);
  });
});
