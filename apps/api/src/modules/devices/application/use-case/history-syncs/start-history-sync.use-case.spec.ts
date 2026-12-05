import { HistorySyncTracker } from "@modules/devices/application/service/history-sync-tracker.service";
import { mockHistorySyncsRepository } from "@modules/devices/test/history-syncs.mock";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { PAIRING_IDLE_MS } from "@modules/devices/domain/value-object/history-sync";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";
import { StartHistorySyncUseCase } from "./start-history-sync.use-case";

describe("StartHistorySyncUseCase", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  beforeEach(() => void vi.useFakeTimers({ now }));
  afterEach(() => void vi.useRealTimers());

  const setup = () => {
    const devices = new InMemoryDevicesRepository();
    const repository = mockHistorySyncsRepository();
    const logger = mockLoggerProvider();
    const tracker = new HistorySyncTracker(repository, logger);
    const runner = { execute: vi.fn(async (_id: string) => undefined) };
    const sut = new StartHistorySyncUseCase(
      devices,
      repository,
      tracker,
      runner,
      logger,
    );
    const device = devices.seed({ accountId: "acc-1", status: "CONNECTED" });
    return { devices, repository, tracker, runner, logger, sut, device };
  };

  it("starts an import of a connected WhatsApp Web device, in the background", async () => {
    const { tracker, runner, sut, device } = setup();
    const out = await sut.execute("acc-1", device.id);
    expect(out).toMatchObject({
      deviceId: device.id,
      deviceName: device.name,
      trigger: "MANUAL",
      status: "QUEUED",
    });
    expect(runner.execute).toHaveBeenCalledExactlyOnceWith(out.id);
    expect(tracker.list("acc-1", { active: true })[0]?.id).toBe(out.id);
  });

  it("takes the place of the pairing import", async () => {
    const { repository, sut, device } = setup();
    await sut.execute("acc-1", device.id);
    expect(repository.stopPairing).toHaveBeenCalledExactlyOnceWith(
      "acc-1",
      device.id,
      new Date(now.getTime() - PAIRING_IDLE_MS),
    );
  });

  it("returns the active one instead of starting a second", async () => {
    const { runner, sut, device } = setup();
    const first = await sut.execute("acc-1", device.id);
    const second = await sut.execute("acc-1", device.id);
    expect(second.id).toBe(first.id);
    expect(runner.execute).toHaveBeenCalledOnce();
  });

  it("an import that stops on an error ends as FAILED, and is logged", async () => {
    const { tracker, runner, logger, sut, device } = setup();
    runner.execute.mockRejectedValueOnce(new TypeError("boom"));
    const out = await sut.execute("acc-1", device.id);
    await vi.waitFor(() =>
      expect(
        tracker.list("acc-1", { active: false })[0]?.toJSON(),
      ).toMatchObject({
        id: out.id,
        status: "FAILED",
        errorCode: ErrorCodes.INTERNAL_ERROR,
      }),
    );
    expect(logger.error).toHaveBeenCalledWith(
      { deviceId: device.id, error: "TypeError" },
      expect.any(String),
    );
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
    const { repository, sut, device } = setup();
    await expect(sut.execute("acc-2", device.id)).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(repository.stopPairing).not.toHaveBeenCalled();
  });
});
