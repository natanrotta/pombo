import { startRepeating } from "./start-repeating";

describe("startRepeating", () => {
  const logger = { error: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("runs now, then after each interval", async () => {
    const task = vi.fn().mockResolvedValue(undefined);
    const stop = startRepeating("t", 1000, task, logger);
    expect(task).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(task).toHaveBeenCalledTimes(3);
    await stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(task).toHaveBeenCalledTimes(3);
  });

  it("a slow run never overlaps the next", async () => {
    let finish = (): void => {};
    const task = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const stop = startRepeating("t", 1000, task, logger);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(task).toHaveBeenCalledTimes(1);

    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(task).toHaveBeenCalledTimes(2);
    finish();
    await stop();
  });

  it("logs a failure and goes on", async () => {
    const task = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(undefined);
    const stop = startRepeating("t", 1000, task, logger);
    await vi.advanceTimersByTimeAsync(1000);
    expect(task).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith(
      { job: "t", message: "boom" },
      "background job failed",
    );
    await stop();
  });

  it("stopping waits for the run in progress, and starts no other", async () => {
    let finish = (): void => {};
    const task = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const stop = startRepeating("t", 1000, task, logger);
    let stopped = false;
    const stopping = stop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(5000);
    expect(stopped).toBe(false);

    finish();
    await stopping;
    await vi.advanceTimersByTimeAsync(5000);
    expect(task).toHaveBeenCalledTimes(1);
  });
});
