import type { TemplateSync } from "@/modules/templates/domain/entities/Template";

/** How often a running import is asked about. */
export const SYNC_POLL_MS = 2_000;
/** After this, a running import is not followed any more: it is stuck, or
 *  Meta is slow, and the auto-sync of the API takes it from there. */
export const SYNC_POLL_LIMIT_MS = 5 * 60 * 1000;

/** An import that runs for longer than it should, as of `at` (when it was
 *  last fetched). */
export function isSyncStalled(
  sync: TemplateSync | null | undefined,
  at: number,
): boolean {
  if (sync?.status !== "RUNNING") return false;
  return at - Date.parse(sync.startedAt) > SYNC_POLL_LIMIT_MS;
}

/** The `refetchInterval` of a query with an import: only while it runs, and
 *  not after it stalled. */
export function syncPollInterval(
  sync: TemplateSync | null | undefined,
  at: number,
): number | false {
  return sync?.status === "RUNNING" && !isSyncStalled(sync, at)
    ? SYNC_POLL_MS
    : false;
}
