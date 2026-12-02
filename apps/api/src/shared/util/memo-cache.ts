export interface MemoCacheOptions {
  /** How long a value is reused. */
  ttlMs: number;
  /** The oldest entries go first once there are more. */
  maxEntries: number;
  now?: () => number;
}

/**
 * A small in-process cache of the result of an async lookup, per key. Callers
 * that ask for the same key at once share one lookup. A lookup that fails is
 * not remembered: the next call tries again. It lives in one process only, so
 * it is for what is cheap to ask again elsewhere (a short-lived answer of a
 * third party), never for state.
 */
export class MemoCache<T> {
  private readonly entries = new Map<
    string,
    { value: Promise<T>; expiresAt: number }
  >();
  private readonly now: () => number;

  constructor(private readonly options: MemoCacheOptions) {
    this.now = options.now ?? Date.now;
  }

  get(key: string, load: () => Promise<T>): Promise<T> {
    const now = this.now();
    const found = this.entries.get(key);
    if (found && found.expiresAt > now) return found.value;
    this.entries.delete(key);

    const value = load();
    this.entries.set(key, { value, expiresAt: now + this.options.ttlMs });
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.options.maxEntries) break;
      this.entries.delete(oldest);
    }
    return value;
  }
}
