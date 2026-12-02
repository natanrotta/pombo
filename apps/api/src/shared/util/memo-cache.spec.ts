import { MemoCache } from "./memo-cache";

describe("MemoCache", () => {
  let now = 0;
  const cache = () =>
    new MemoCache<string>({ ttlMs: 1_000, maxEntries: 2, now: () => now });

  beforeEach(() => {
    now = 0;
  });

  it("reuses a value until it expires", async () => {
    const sut = cache();
    const load = vi.fn().mockResolvedValueOnce("a").mockResolvedValueOnce("b");
    expect(await sut.get("k", load)).toBe("a");
    now = 999;
    expect(await sut.get("k", load)).toBe("a");
    now = 1_000;
    expect(await sut.get("k", load)).toBe("b");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("shares one lookup between callers at once, per key", async () => {
    const sut = cache();
    let resolve!: (value: string) => void;
    const load = vi.fn(
      () =>
        new Promise<string>((done) => {
          resolve = done;
        }),
    );
    const both = Promise.all([sut.get("k", load), sut.get("k", load)]);
    resolve("a");
    expect(await both).toEqual(["a", "a"]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await sut.get("other", () => Promise.resolve("b"))).toBe("b");
  });

  it("forgets a failure", async () => {
    const sut = cache();
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce("a");
    await expect(sut.get("k", load)).rejects.toThrow("down");
    expect(await sut.get("k", load)).toBe("a");
  });

  it("keeps at most its size, dropping the oldest", async () => {
    const sut = cache();
    const load = vi.fn((value: string) => Promise.resolve(value));
    await sut.get("a", () => load("a"));
    await sut.get("b", () => load("b"));
    await sut.get("c", () => load("c"));
    await sut.get("b", () => load("b2"));
    expect(await sut.get("a", () => load("a2"))).toBe("a2");
    expect(load).toHaveBeenCalledTimes(4);
  });
});
