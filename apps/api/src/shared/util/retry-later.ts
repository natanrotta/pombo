/** How long after the first attempt each new one runs. */
const DELAYS_MS: readonly number[] = [1_000, 5_000, 30_000];
/** One more than this is dropped: what feeds it comes from outside. */
const MAX_WAITING = 5_000;

/**
 * Tries again, a few times, something that depends on what is still on its
 * way. Only in the memory of this process: a restart drops what waits, so it
 * is for work that may be lost. The timers never keep the process alive.
 */
export class RetryLater {
  private waiting = 0;
  private readonly keys = new Set<string>();

  constructor(
    private readonly delaysMs: readonly number[] = DELAYS_MS,
    private readonly maxWaiting = MAX_WAITING,
  ) {}

  /** How many still wait for an attempt. */
  get size(): number {
    return this.waiting;
  }

  /**
   * `attempt` answers whether it is settled: false, or a failure, runs it
   * again after the next delay, and after the last one it is given up. With a
   * `key`, nothing is scheduled while something of that key still waits: what
   * feeds it may deliver the same thing many times.
   */
  schedule(attempt: () => Promise<boolean>, key?: string): void {
    if (key !== undefined && this.keys.has(key)) return;
    if (this.waiting >= this.maxWaiting) return;
    this.waiting += 1;
    if (key !== undefined) this.keys.add(key);
    this.wait(attempt, key, 0);
  }

  private wait(
    attempt: () => Promise<boolean>,
    key: string | undefined,
    index: number,
  ): void {
    const delayMs = this.delaysMs[index];
    if (delayMs === undefined) {
      this.release(key);
      return;
    }
    setTimeout(() => {
      void Promise.resolve()
        .then(attempt)
        .catch(() => false)
        .then((isSettled) => {
          if (isSettled) this.release(key);
          else this.wait(attempt, key, index + 1);
        });
    }, delayMs).unref();
  }

  private release(key: string | undefined): void {
    this.waiting -= 1;
    if (key !== undefined) this.keys.delete(key);
  }
}
