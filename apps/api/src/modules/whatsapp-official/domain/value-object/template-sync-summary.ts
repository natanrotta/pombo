import type { TemplateSyncDTO } from "@pingo/shared-types";

const byStart = (a: TemplateSyncDTO, b: TemplateSyncDTO): number =>
  a.startedAt.localeCompare(b.startedAt);

/**
 * The newest import of several WABAs, as one: running while any runs, failed
 * when any failed, never (null) while one of the `wabaCount` has none, and
 * otherwise as old as the oldest, with what they all saved.
 */
export function summarizeSyncs(
  syncs: readonly TemplateSyncDTO[],
  wabaCount = syncs.length,
): TemplateSyncDTO | null {
  if (syncs.length === 0) return null;
  const sorted = [...syncs].sort(byStart);
  const savedTemplates = sorted.reduce(
    (sum, sync) => sum + sync.savedTemplates,
    0,
  );
  const running = sorted.filter((sync) => sync.status === "RUNNING");
  if (running.length > 0) {
    return { ...running[running.length - 1]!, savedTemplates };
  }
  const failed = sorted.filter((sync) => sync.status === "FAILED");
  if (failed.length > 0) {
    return { ...failed[failed.length - 1]!, savedTemplates };
  }
  if (syncs.length < wabaCount) return null;
  return { ...sorted[0]!, savedTemplates };
}
