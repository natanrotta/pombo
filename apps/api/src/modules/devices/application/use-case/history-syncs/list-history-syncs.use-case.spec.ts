import { HistorySyncTracker } from "@modules/devices/application/service/history-sync-tracker.service";
import { PAIRING_IDLE_MS } from "@modules/devices/domain/value-object/history-sync";
import {
  makeHistorySync,
  mockHistorySyncsRepository,
} from "@modules/devices/test/history-syncs.mock";
import { mockLoggerProvider } from "@test/mocks";
import { ListHistorySyncsUseCase } from "./list-history-syncs.use-case";

describe("ListHistorySyncsUseCase", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  beforeEach(() => void vi.useFakeTimers({ now }));
  afterEach(() => void vi.useRealTimers());

  const setup = () => {
    const repository = mockHistorySyncsRepository();
    const tracker = new HistorySyncTracker(repository, mockLoggerProvider());
    return {
      repository,
      tracker,
      sut: new ListHistorySyncsUseCase(tracker, repository),
    };
  };

  it("has the sync now ones of this process and the pairing ones, newest first, of the account only", async () => {
    const { repository, tracker, sut } = setup();
    const mine = tracker.start(
      { accountId: "acc-1", deviceId: "d-1", deviceName: "Phone" },
      now,
    ).sync;
    tracker.start(
      { accountId: "acc-2", deviceId: "d-2", deviceName: "Other" },
      now,
    );
    const pairing = makeHistorySync({
      id: "d-3",
      deviceId: "d-3",
      trigger: "PAIRING",
      status: "RUNNING",
      createdAt: new Date(now.getTime() - 60_000),
    });
    repository.listPairing.mockResolvedValue([pairing]);

    const out = await sut.execute("acc-1", { active: true });
    expect(out.map((sync) => sync.id)).toEqual([mine.id, "d-3"]);
    expect(repository.listPairing).toHaveBeenCalledExactlyOnceWith(
      "acc-1",
      new Date(now.getTime() - PAIRING_IDLE_MS),
      { active: true },
    );
  });

  it("active: only the ones still running", async () => {
    const { tracker, sut } = setup();
    const ended = tracker.start(
      { accountId: "acc-1", deviceId: "d-1", deviceName: "Phone" },
      now,
    ).sync;
    tracker.finish(ended.id, "DONE", null, now);
    expect(await sut.execute("acc-1", { active: true })).toEqual([]);
    expect(await sut.execute("acc-1", { active: false })).toMatchObject([
      { id: ended.id, status: "DONE" },
    ]);
  });
});
