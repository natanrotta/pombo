import { mockHistorySyncsRepository } from "@modules/devices/test/history-syncs.mock";
import { mockLoggerProvider } from "@test/mocks";
import { HistorySyncTracker } from "./history-sync-tracker.service";

describe("HistorySyncTracker", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const device = { accountId: "acc-1", deviceId: "d-1", deviceName: "Phone" };

  const setup = () => {
    const repository = mockHistorySyncsRepository();
    const logger = mockLoggerProvider();
    return {
      repository,
      logger,
      sut: new HistorySyncTracker(repository, logger),
    };
  };

  it("keeps one active import per device", () => {
    const { sut } = setup();
    const first = sut.start(device, now);
    const second = sut.start(device, now);
    expect(first.isNew).toBe(true);
    expect(second).toMatchObject({ isNew: false, sync: { id: first.sync.id } });

    sut.finish(first.sync.id, "DONE", null, now);
    const third = sut.start(device, now);
    expect(third.isNew).toBe(true);
    // Only the last one of a device stays.
    expect(sut.list("acc-1", { active: false }).map(({ id }) => id)).toEqual([
      third.sync.id,
    ]);
  });

  it("moves only while active, and stops once canceled", () => {
    const { sut } = setup();
    const { id } = sut.start(device, now).sync;
    expect(sut.begin(id, now)).toBe(true);
    expect(sut.progress(id, { done: 1, total: 2 })).toBe(true);
    expect(sut.cancel("acc-1", id, now)?.status).toBe("CANCELED");
    expect(sut.progress(id, { done: 2, total: 2 })).toBe(false);
    expect(sut.finish(id, "DONE", null, now)).toBe(false);
    expect(sut.findActive(id)).toBeNull();
    expect(sut.list("acc-1", { active: false })[0]?.toJSON()).toMatchObject({
      status: "CANCELED",
      done: 1,
      total: 2,
    });
  });

  it("never gives the import of another account (R1)", () => {
    const { sut } = setup();
    const { id } = sut.start(device, now).sync;
    expect(sut.cancel("acc-2", id, now)).toBeNull();
    expect(sut.list("acc-2", { active: false })).toEqual([]);
    expect(sut.findActive(id)?.status).toBe("QUEUED");
  });

  it("tells each change, and a notice that fails never fails the import", async () => {
    const { sut, repository, logger } = setup();
    repository.notifyInternal.mockRejectedValueOnce(new TypeError("down"));
    const { id } = sut.start(device, now).sync;
    expect(sut.begin(id, now)).toBe(true);
    expect(repository.notifyInternal).toHaveBeenLastCalledWith("acc-1", "d-1", {
      id,
      status: "RUNNING",
      done: 0,
      total: 0,
      errorCode: null,
    });
    await vi.waitFor(() =>
      expect(logger.warn).toHaveBeenCalledWith(
        { deviceId: "d-1", error: "TypeError" },
        expect.any(String),
      ),
    );
  });

  it("ends every active one when the process stops", () => {
    const { sut } = setup();
    const { id } = sut.start(device, now).sync;
    sut.stopAll("SHUTTING_DOWN", now);
    expect(sut.findActive(id)).toBeNull();
    expect(sut.list("acc-1", { active: false })[0]?.toJSON()).toMatchObject({
      status: "FAILED",
      errorCode: "SHUTTING_DOWN",
    });
  });
});
