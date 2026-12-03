import { TooManyRequestsError } from "@shared/error";

/**
 * At most `max` runs at once per key, in this process; one more is refused
 * with a 429 instead of waiting. For work that holds a connection or memory
 * for long, such as an upload, so one account cannot take it all.
 */
export class LimitPerKey {
  private readonly running = new Map<string, number>();

  constructor(
    private readonly max: number,
    private readonly message = "Too many at once",
  ) {}

  async run<R>(key: string, work: () => Promise<R>): Promise<R> {
    const now = this.running.get(key) ?? 0;
    if (now >= this.max) throw new TooManyRequestsError(this.message);
    this.running.set(key, now + 1);
    try {
      return await work();
    } finally {
      const left = this.running.get(key)! - 1;
      if (left > 0) this.running.set(key, left);
      else this.running.delete(key);
    }
  }
}
