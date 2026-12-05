import { HistorySyncTracker } from "@modules/devices/application/service/history-sync-tracker.service";
import { PAIRING_IDLE_MS } from "@modules/devices/domain/value-object/history-sync";
import {
  makeHistorySync,
  mockHistorySyncsRepository,
} from "@modules/devices/test/history-syncs.mock";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";
import { CancelHistorySyncUseCase } from "./cancel-history-sync.use-case";

describe("CancelHistorySyncUseCase", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  beforeEach(() => void vi.useFakeTimers({ now }));
  afterEach(() => void vi.useRealTimers());

  const setup = () => {
    const repository = mockHistorySyncsRepository();
    const tracker = new HistorySyncTracker(repository, mockLoggerProvider());
    const start = (accountId: string) =>
      tracker.start(
        { accountId, deviceId: `device-of-${accountId}`, deviceName: "Phone" },
        now,
      ).sync;
    return {
      repository,
      tracker,
      start,
      sut: new CancelHistorySyncUseCase(tracker, repository),
    };
  };

  it("cancels an active sync now", async () => {
    const { start, repository, sut } = setup();
    const sync = start("acc-1");
    const out = await sut.execute("acc-1", sync.id);
    expect(out).toMatchObject({
      status: "CANCELED",
      finishedAt: now.toISOString(),
    });
    expect(repository.stopPairing).not.toHaveBeenCalled();
  });

  it("leaves one that already ended as it is", async () => {
    const { start, tracker, sut } = setup();
    const sync = start("acc-1");
    tracker.finish(sync.id, "DONE", null, now);
    expect((await sut.execute("acc-1", sync.id)).status).toBe("DONE");
  });

  it("stops the pairing import, whose id is the device's", async () => {
    const { repository, sut } = setup();
    repository.stopPairing.mockResolvedValue(
      makeHistorySync({ trigger: "PAIRING", status: "CANCELED" }),
    );
    const out = await sut.execute("acc-1", "device-1");
    expect(out.status).toBe("CANCELED");
    expect(repository.stopPairing).toHaveBeenCalledExactlyOnceWith(
      "acc-1",
      "device-1",
      new Date(now.getTime() - PAIRING_IDLE_MS),
    );
  });

  it("does not find another account's import (R3)", async () => {
    const { start, tracker, sut } = setup();
    const sync = start("acc-2");
    await expect(sut.execute("acc-1", sync.id)).rejects.toMatchObject({
      code: ErrorCodes.HISTORY_SYNC_NOT_FOUND,
    });
    expect(tracker.findActive(sync.id)?.status).toBe("QUEUED");
  });
});
