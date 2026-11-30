import type { ZodType, ZodTypeDef } from "zod";

/**
 * A queue. Its jobs only carry ids: the work itself is a row in Postgres, and
 * the job just tells a worker about it. Losing every job loses nothing.
 */
export interface QueueDefinition<T> {
  name: string;
  schema: ZodType<T, ZodTypeDef, unknown>;
  /** Identifies the work, whatever job carries it. It cannot have a ":". */
  key: (data: T) => string;
  /**
   * - `once`: one job per key. A second one is ignored until the first is done.
   * - `wake`: "there is something new at this key". Calls close together become
   *   one job, and one that comes while a job runs is never lost. Two jobs of
   *   one key can run at once, so the work has to allow it.
   */
  mode: "once" | "wake";
  /** Jobs at once, in each worker. `QUEUE_CONCURRENCY` can change it. */
  concurrency: number;
  attempts: number;
  /** The wait before the second attempt. It doubles each time, up to 10 minutes. */
  backoffMs: number;
  /** For all the workers together. */
  limiter?: { max: number; durationMs: number };
  /** Work that waits longer than this failed, even without an error. */
  stuckAfterMs?: number;
}

export interface QueueJob<T> {
  data: T;
}

export type QueueHandler<T> = (job: QueueJob<T>) => Promise<void>;

/** Work that will not be tried again by itself. */
export interface QueueFailure<T = unknown> {
  queue: string;
  /** Null when no job failed: the work only waited for too long. */
  jobId: string | null;
  key: string;
  /** As the job has it. Only for the dead letters. */
  data: unknown;
  /** Null when `data` does not fit the queue: then there is no row to change.
   *  Prisma ignores an `undefined` filter, so using it would change them all. */
  work: T | null;
  /** The code or the class of the error. */
  errorKind: string;
  /** Never has anything that a person wrote. */
  errorMessage: string;
  attempts: number;
  failedAt: Date;
}

export interface PendingWork<T> {
  data: T;
  /** Since when it waits; null when waiting is normal. */
  since: Date | null;
}

/** `gone`: the row does not exist any more. */
export type WorkState = "pending" | "failed" | "done" | "gone";

/**
 * The rows behind a queue. They are what makes it durable: whatever happens to
 * Redis, each one ends done, or in the dead letters.
 */
export interface WorkSource<T> {
  /** The rows that no worker was told about lately. They then count as told. */
  claimPending(now: Date, limit: number): Promise<PendingWork<T>[]>;
  /** Saves the failure in the dead letters (`recordDeadLetter`) and, only when
   *  it was new, marks a pending row as failed, in the same transaction. */
  fail(failure: QueueFailure<T>): Promise<void>;
  /** Makes a failed row pending again. True for one that already is; false when
   *  it must not be processed again. */
  reopen(data: T): Promise<boolean>;
  stateOf(data: T): Promise<WorkState>;
}

export interface QueueRegistration<T = unknown> {
  queue: QueueDefinition<T>;
  source: WorkSource<T>;
}

export interface QueueStatus {
  name: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  workers: number;
  /** Age of the oldest job that waits; null when none does. */
  oldestWaitingMs: number | null;
}

export interface IQueueProvider {
  /** Every process registers every queue; only a worker processes them. */
  register<T>(
    queue: QueueDefinition<T>,
    handler: QueueHandler<T>,
    source: WorkSource<T>,
  ): void;
  registrations(): QueueRegistration[];
  /** Starts to process the registered queues. */
  startWorkers(): void;

  /** Rejects soon when Redis is down. It may have been added even so. */
  add<T>(queue: QueueDefinition<T>, data: T, delayMs?: number): Promise<void>;
  /** For the sweep, which repeats itself: at most one job per key comes from
   *  here, however many times it is called. It never replaces `add`, whose job
   *  is not lost when another one is running. */
  addMissing<T>(queue: QueueDefinition<T>, data: T): Promise<void>;
  /** `add`, for work that is already saved: a failure is only logged,
   *  because the sweep finds it. It never rejects. */
  announce<T>(
    queue: QueueDefinition<T>,
    data: T,
    delayMs?: number,
  ): Promise<void>;

  /** The failed jobs that Redis still has. Each one leaves it as soon as its
   *  failure is saved, so these are the ones that were not. */
  listFailed<T>(
    queue: QueueDefinition<T>,
    offset: number,
    limit: number,
  ): Promise<QueueFailure<T>[]>;
  /** Until it is forgotten, a new job with its id is ignored. In a `once`
   *  queue, the id is the key. */
  forgetFailed(queueName: string, jobId: string): Promise<void>;
  /** Null when Redis does not answer. */
  getStatuses(): Promise<QueueStatus[] | null>;
  /** Waits for the jobs in progress. */
  shutdown(): Promise<void>;
}
