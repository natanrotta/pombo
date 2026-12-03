import { InMemoryApiUsageRepository } from "@modules/account/test/in-memory-api-usage.repository";
import { mockLoggerProvider } from "@test/mocks";
import { API_USAGE_MAX_KEYS, ApiUsageRecorder } from "./api-usage-recorder";

const at = (iso: string) => new Date(iso);
const SINCE = at("2026-12-03T00:00:00Z");

describe("ApiUsageRecorder", () => {
  let repository: InMemoryApiUsageRepository;
  let logger: ReturnType<typeof mockLoggerProvider>;
  let sut: ApiUsageRecorder;

  beforeEach(() => {
    repository = new InMemoryApiUsageRepository();
    logger = mockLoggerProvider();
    sut = new ApiUsageRecorder(repository, logger);
  });

  it("adds the requests up per account and hour, and writes nothing yet", async () => {
    const add = vi.spyOn(repository, "addInternal");
    sut.record("a", at("2026-12-03T10:01:00Z"));
    sut.record("a", at("2026-12-03T10:59:00Z"));
    sut.record("a", at("2026-12-03T11:00:00Z"));
    sut.record("b", at("2026-12-03T10:30:00Z"));
    expect(sut.pending).toBe(3);
    expect(add).not.toHaveBeenCalled();
  });

  it("writes one statement per account and hour, then starts over", async () => {
    const add = vi.spyOn(repository, "addInternal");
    for (let i = 0; i < 50; i++) sut.record("a", at("2026-12-03T10:00:00Z"));
    sut.record("b", at("2026-12-03T10:00:00Z"));

    await sut.flush();

    expect(add).toHaveBeenCalledTimes(2);
    expect(add).toHaveBeenCalledWith("a", at("2026-12-03T10:00:00Z"), 50);
    expect(await repository.hourly("a", SINCE)).toEqual([
      { hour: at("2026-12-03T10:00:00Z"), count: 50 },
    ]);
    expect(sut.pending).toBe(0);
    await sut.flush();
    expect(add).toHaveBeenCalledTimes(2);
  });

  it("runs one flush at a time", async () => {
    let release!: () => void;
    const add = vi.spyOn(repository, "addInternal").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    sut.record("a", at("2026-12-03T10:00:00Z"));
    const first = sut.flush();
    const second = sut.flush();
    expect(second).toBe(first);
    release();
    await first;
    expect(add).toHaveBeenCalledTimes(1);
  });

  it("keeps a count whose write failed, added to what came since, for the next flush", async () => {
    const add = vi
      .spyOn(repository, "addInternal")
      .mockRejectedValueOnce(new Error("db down"));
    sut.record("a", at("2026-12-03T10:00:00Z"));
    sut.record("a", at("2026-12-03T10:00:00Z"));

    await sut.flush();
    expect(sut.pending).toBe(1);
    expect(logger.warn).toHaveBeenCalledTimes(1);

    sut.record("a", at("2026-12-03T10:10:00Z"));
    await sut.flush();
    expect(add).toHaveBeenLastCalledWith("a", at("2026-12-03T10:00:00Z"), 3);
    expect(await repository.hourly("a", SINCE)).toEqual([
      { hour: at("2026-12-03T10:00:00Z"), count: 3 },
    ]);
  });

  it("keeps at most the bound, drops the rest and logs only how many", async () => {
    for (let i = 0; i < API_USAGE_MAX_KEYS; i++) {
      sut.record(`account-${i}`, at("2026-12-03T10:00:00Z"));
    }
    // A known key still adds up; a new one is dropped.
    sut.record("account-0", at("2026-12-03T10:00:00Z"));
    sut.record("new-1", at("2026-12-03T10:00:00Z"));
    sut.record("new-2", at("2026-12-03T10:00:00Z"));
    expect(sut.pending).toBe(API_USAGE_MAX_KEYS);

    await sut.flush();

    expect(await repository.hourly("account-0", SINCE)).toEqual([
      { hour: at("2026-12-03T10:00:00Z"), count: 2 },
    ]);
    expect(await repository.hourly("new-1", SINCE)).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(
      { dropped: 2, limit: API_USAGE_MAX_KEYS },
      expect.any(String),
    );
  });
});
