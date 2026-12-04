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
   * again after the next delay, and after the last one it is given up.
   * `isLast` tells it that no other attempt follows.
   */
  schedule(attempt: (isLast: boolean) => Promise<boolean>): void {
    if (this.waiting >= this.maxWaiting) return;
    this.waiting += 1;
    this.wait(attempt, 0);
  }

  private wait(
    attempt: (isLast: boolean) => Promise<boolean>,
    index: number,
  ): void {
    const delayMs = this.delaysMs[index];
    if (delayMs === undefined) {
      this.waiting -= 1;
      return;
    }
    setTimeout(() => {
      void Promise.resolve()
        .then(() => attempt(index === this.delaysMs.length - 1))
        .catch(() => false)
        .then((isSettled) => {
          if (isSettled) this.waiting -= 1;
          else this.wait(attempt, index + 1);
        });
    }, delayMs).unref();
  }
}
