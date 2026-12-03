import { TooManyRequestsError } from "@shared/error";
import { LimitPerKey } from "./limit-per-key";

describe("LimitPerKey", () => {
  const pending = () => {
    let release!: () => void;
    const done = new Promise<void>((resolve) => (release = resolve));
    return { done, release };
  };

  it("refuses one more than the limit for the same key", async () => {
    const limit = new LimitPerKey(2);
    const a = pending();
    const b = pending();
    const first = limit.run("acc", () => a.done);
    const second = limit.run("acc", () => b.done);

    await expect(limit.run("acc", async () => 1)).rejects.toThrow(
      TooManyRequestsError,
    );
    a.release();
    b.release();
    await Promise.all([first, second]);
  });

  it("counts each key apart", async () => {
    const limit = new LimitPerKey(1);
    const a = pending();
    const first = limit.run("one", () => a.done);

    await expect(limit.run("two", async () => "ok")).resolves.toBe("ok");
    a.release();
    await first;
  });

  it("frees the place when the work fails", async () => {
    const limit = new LimitPerKey(1);

    await expect(
      limit.run("acc", () => Promise.reject(new Error("boom"))),
    ).rejects.toThrow("boom");
    await expect(limit.run("acc", async () => "again")).resolves.toBe("again");
  });
});
