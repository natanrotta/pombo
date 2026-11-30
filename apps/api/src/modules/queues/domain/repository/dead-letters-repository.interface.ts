import type { QueueFailure } from "@shared/provider/queue-provider.interface";
import type { DeadLetter } from "../entity/dead-letter.entity";

/** Every filter that is given has to match. */
export interface DeadLetterFilter {
  id?: string | undefined;
  queue?: string | undefined;
  errorKind?: string | undefined;
}

/**
 * The dead letters of every account. They belong to who operates this Pingo, so
 * nothing here is reachable from a request.
 */
export interface IDeadLettersRepository {
  /** For work that has no row to mark as failed. With one, the module that owns
   *  it calls `recordDeadLetter` (`core/database`), in its own transaction. */
  record(failure: QueueFailure): Promise<void>;
  /** The ones that are not over, the oldest failure first. */
  list(filter: DeadLetterFilter, limit: number): Promise<DeadLetter[]>;
  /** By queue, only the ones that wait for a person. */
  countOpen(): Promise<Record<string, number>>;

  /** Asks the workers to process them again. Returns how many. */
  requestRedrive(filter: DeadLetterFilter): Promise<number>;
  listRedriveRequests(queues: string[], limit: number): Promise<DeadLetter[]>;
  markRedriven(id: string, now: Date): Promise<void>;

  /** The open and the redriven ones whose last change was before `before`, by
   *  id, after `afterId`. */
  listUnsettled(
    before: Date,
    afterId: string,
    limit: number,
  ): Promise<DeadLetter[]>;
  /** Only if it did not fail again meanwhile. */
  resolve(letter: DeadLetter, now: Date): Promise<void>;
  discard(letter: DeadLetter, note: string, now: Date): Promise<void>;

  /** Purges the ones that are over. */
  purge(before: Date): Promise<number>;
}
