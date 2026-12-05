import { HistorySyncTracker } from "@modules/devices/application/service/history-sync-tracker.service";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { mockHistorySyncsRepository } from "@modules/devices/test/history-syncs.mock";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";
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
    const repository = mockHistorySyncsRepository();
    const tracker = new HistorySyncTracker(repository, mockLoggerProvider());
    const gateway = new FakeWhatsAppGateway();
    const sut = new RunHistorySyncUseCase(
      tracker,
      repository,
      devices,
      gateway,
    );
    const device = devices.seed({ accountId: "acc-1", status: "CONNECTED" });
    repository.listChatsInternal.mockResolvedValue([
      { id: "c-1", jid: "1@lid" },
      { id: "c-2", jid: "2@lid" },
    ]);
    const { sync } = tracker.start(
      { accountId: "acc-1", deviceId: device.id, deviceName: device.name },
      new Date(),
    );
    const current = () => tracker.list("acc-1", { active: false })[0]!.toJSON();
    const run = async () => {
      const pending = sut.execute(sync.id);
      pending.catch(() => undefined); // awaited below, after the timers
      await vi.runAllTimersAsync();
      await pending;
    };
    return {
      devices,
      repository,
      tracker,
      gateway,
      device,
      sync,
      current,
      run,
    };
  };

  it("asks each chat for older messages until the phone has none older", async () => {
    const { gateway, device, current, run } = setup();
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
    expect(current()).toMatchObject({ status: "DONE", done: 2, total: 2 });
    expect(current().startedAt).not.toBeNull();
  });

  it("tells every step to the dashboards", async () => {
    const { repository, device, sync, run } = setup();
    await run();
    const told = repository.notifyInternal.mock.calls.map(
      ([accountId, deviceId, { id, status, done, total }]) => [
        accountId,
        deviceId,
        id,
        status,
        done,
        total,
      ],
    );
    expect(told).toEqual([
      ["acc-1", device.id, sync.id, "QUEUED", 0, 0],
      ["acc-1", device.id, sync.id, "RUNNING", 0, 0],
      ["acc-1", device.id, sync.id, "RUNNING", 0, 2],
      ["acc-1", device.id, sync.id, "RUNNING", 1, 2],
      ["acc-1", device.id, sync.id, "RUNNING", 2, 2],
      ["acc-1", device.id, sync.id, "DONE", 2, 2],
    ]);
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

  it("stops before the next chat once it was canceled", async () => {
    const { tracker, gateway, sync, current, run } = setup();
    gateway.onCall = (call) => {
      if (call.includes("1@lid")) tracker.cancel("acc-1", sync.id, new Date());
    };
    await run();
    expect(gateway.calls.some((call) => call.includes("2@lid"))).toBe(false);
    expect(current().status).toBe("CANCELED");
  });

  it("fails as unavailable when the device is not connected", async () => {
    const { devices, gateway, device, current, run } = setup();
    devices.patch(device.id, { status: "DISCONNECTED" });
    await run();
    expect(gateway.calls).toEqual([]);
    expect(current()).toMatchObject({
      status: "FAILED",
      errorCode: ErrorCodes.HISTORY_SYNC_UNAVAILABLE,
    });
  });

  it("fails as unavailable when the session drops halfway", async () => {
    const { gateway, current, run } = setup();
    gateway.failure = new ServiceUnavailableError(
      "offline",
      undefined,
      ErrorCodes.DEVICE_OFFLINE,
    );
    await run();
    expect(current()).toMatchObject({
      status: "FAILED",
      errorCode: ErrorCodes.HISTORY_SYNC_UNAVAILABLE,
    });
  });

  it("raises any other error to who started it", async () => {
    const { gateway, run } = setup();
    gateway.failure = new Error("boom");
    await expect(run()).rejects.toThrow("boom");
  });

  it("does nothing for an import that ended, or that this process does not run", async () => {
    const { tracker, gateway, sync, run, repository, devices } = setup();
    tracker.cancel("acc-1", sync.id, new Date());
    await run();
    await new RunHistorySyncUseCase(
      tracker,
      repository,
      devices,
      gateway,
    ).execute("unknown");
    expect(gateway.calls).toEqual([]);
  });
});
