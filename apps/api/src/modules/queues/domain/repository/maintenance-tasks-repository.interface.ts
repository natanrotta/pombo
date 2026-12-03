import type { WorkState } from "@shared/provider/queue-provider.interface";

/**
 * The nightly cleanup tasks (`maintenance_task`), one row per task. They belong
 * to who operates this Pingo, so nothing here is reachable from a request.
 */
export interface IMaintenanceTasksRepository {
  /**
   * The tasks among `names` that did not run on `day` (`YYYY-MM-DD`) or later.
   * They then count as run on it, so only one process gets each one: whatever
   * happens to its job, it runs again only on the next day, or when redriven.
   */
  claimDue(
    names: readonly string[],
    day: string,
    now: Date,
    limit: number,
  ): Promise<string[]>;
  /** The run that was claimed ended well. */
  finish(name: string, deleted: number, now: Date): Promise<void>;
  /** Lets the sweep claim it again today. False when there is no such task. */
  reopen(name: string): Promise<boolean>;
  /** `done` once the last claimed run ended well; `gone` without a row. */
  stateOf(name: string): Promise<WorkState>;
}
