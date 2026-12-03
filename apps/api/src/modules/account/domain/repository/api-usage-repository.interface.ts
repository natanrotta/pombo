/** The requests of one hour, counted from the hour's start (UTC). */
export interface ApiUsageHour {
  hour: Date;
  count: number;
}

/**
 * How many requests an account's tokens made to `/api/v1` and `/api/mcp`, one
 * row per account and hour. Only counts: nothing about the request is stored.
 */
export interface IApiUsageRepository {
  // ── System (the counts a process gathered from authenticated requests) ────
  /** Adds `count` to the account's hour, in one statement. Nothing happens
   *  for an account that no longer exists. */
  addInternal(accountId: string, hour: Date, count: number): Promise<void>;

  // ── Tenant-scoped ───────────────────────────────────────────────────────
  /** The hours from `since` on that had a request, oldest first. */
  hourly(accountId: string, since: Date): Promise<ApiUsageHour[]>;

  // ── Maintenance (every account) ──────────────────────────────────────────
  /** Deletes the hours before `before`, and says how many. */
  purgeInternal(before: Date): Promise<number>;
}

/** The start of the UTC hour of `at`. */
export const hourOf = (at: Date): Date => {
  const hour = new Date(at);
  hour.setUTCMinutes(0, 0, 0);
  return hour;
};
