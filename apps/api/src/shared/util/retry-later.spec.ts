import { RetryLater } from "./retry-later";

describe("RetryLater", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("tries again after 1 s, 5 s and 30 s, and then gives up", async () => {
    const sut = new RetryLater();
    const attempt = vi.fn().mockResolvedValue(false);
    sut.schedule(attempt);

    expect(attempt).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(999);
    expect(attempt).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(attempt).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(attempt).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(attempt).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(attempt).toHaveBeenCalledTimes(3);
    expect(sut.size).toBe(0);

    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(attempt).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("with a key, nothing more is scheduled while one of that key waits", async () => {
    const sut = new RetryLater([10, 10]);
    const first = vi.fn().mockResolvedValue(false);
    const again = vi.fn().mockResolvedValue(true);
    const other = vi.fn().mockResolvedValue(true);
    sut.schedule(first, "status:1");
    sut.schedule(again, "status:1");
    sut.schedule(other, "status:2");
    expect(sut.size).toBe(2);

    await vi.advanceTimersByTimeAsync(15);
    // Still waiting for its second attempt: the same thing delivered again.
    sut.schedule(again, "status:1");
    await vi.advanceTimersByTimeAsync(10);
    expect(first).toHaveBeenCalledTimes(2);
    expect(again).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledOnce();
    expect(sut.size).toBe(0);

    // Given up: the key is free again, as it is once settled.
    sut.schedule(again, "status:1");
    await vi.advanceTimersByTimeAsync(10);
    expect(again).toHaveBeenCalledOnce();
    sut.schedule(again, "status:1");
    await vi.advanceTimersByTimeAsync(10);
    expect(again).toHaveBeenCalledTimes(2);
    expect(sut.size).toBe(0);
  });

  it("stops at the attempt that settles it", async () => {
    const sut = new RetryLater();
    const attempt = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    sut.schedule(attempt);
    expect(sut.size).toBe(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(sut.size).toBe(0);
  });

  it("an attempt that fails is tried again, and never raised", async () => {
    const sut = new RetryLater([10, 10]);
    const attempt = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new Error("no database"))
      .mockImplementationOnce(() => {
        throw new Error("not even a promise");
      });
    sut.schedule(attempt);

    await vi.advanceTimersByTimeAsync(20);
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(sut.size).toBe(0);
  });

  it("each one waits on its own", async () => {
    const sut = new RetryLater([10]);
    const first = vi.fn().mockResolvedValue(true);
    const second = vi.fn().mockResolvedValue(true);
    sut.schedule(first);
    await vi.advanceTimersByTimeAsync(5);
    sut.schedule(second);

    await vi.advanceTimersByTimeAsync(5);
    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5);
    expect(second).toHaveBeenCalledOnce();
  });

  it("drops what comes when too many already wait", async () => {
    const sut = new RetryLater([10], 1);
    const kept = vi.fn().mockResolvedValue(true);
    const dropped = vi.fn().mockResolvedValue(true);
    sut.schedule(kept);
    sut.schedule(dropped);

    await vi.advanceTimersByTimeAsync(10);
    expect(kept).toHaveBeenCalledOnce();
    expect(dropped).not.toHaveBeenCalled();

    // There is room again.
    sut.schedule(dropped);
    await vi.advanceTimersByTimeAsync(10);
    expect(dropped).toHaveBeenCalledOnce();
  });

  it("never keeps the process alive", () => {
    const unref = vi.fn();
    const spy = vi
      .spyOn(globalThis, "setTimeout")
      .mockReturnValue({ unref } as unknown as NodeJS.Timeout);
    new RetryLater().schedule(async () => true);
    expect(unref).toHaveBeenCalledOnce();
    spy.mockRestore();
  });
});
