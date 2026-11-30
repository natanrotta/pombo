import { inject, injectable } from "tsyringe";
import {
  type Job,
  type JobsOptions,
  Queue,
  UnrecoverableError,
  Worker,
} from "bullmq";
import { env } from "@core/config";
import { DI_TOKENS } from "@core/container/tokens";
import { errorReporter } from "@core/service/error-reporter";
import {
  InternalError,
  PermanentError,
  ServiceUnavailableError,
} from "@shared/error";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type {
  IQueueProvider,
  QueueDefinition,
  QueueFailure,
  QueueHandler,
  QueueRegistration,
  QueueStatus,
  WorkSource,
} from "@shared/provider/queue-provider.interface";
import {
  describeError,
  formatJobError,
  parseJobError,
  toReportableError,
} from "./job-error";
import { producerConnection, workerConnection } from "./queue-connection";

const PRODUCER_TIMEOUT_MS = 2000;
const MAX_BACKOFF_MS = 10 * 60 * 1000;
/** A failed job leaves Redis when the dead letters have it. Until then it is the
 *  only record, so it is kept by age and never by count. */
const FAILED_JOB_DAYS = 30;
/** Calls within it become one job, which starts only after it. */
const WAKE_WINDOW_MS = 100;
const WAKE_DELAY_MS = 150;
/** A call for later than this shares its job with the others for that second. A
 *  sooner one could share it with the job that makes the call, and be lost. */
const WAKE_LATER_MS = 2000;
const REPORT_WINDOW_MS = 5 * 60 * 1000;

interface Registered extends QueueRegistration {
  handler: QueueHandler<unknown>;
}

@injectable()
export class BullMQQueueProvider implements IQueueProvider {
  private readonly registered = new Map<string, Registered>();
  private readonly queues = new Map<string, Queue>();
  private readonly workers: Worker[] = [];
  /** Failures being saved, which a shutdown waits for. */
  private readonly saving = new Set<Promise<void>>();
  private readonly reportedAt = new Map<string, number>();

  constructor(
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  register<T>(
    queue: QueueDefinition<T>,
    handler: QueueHandler<T>,
    source: WorkSource<T>,
  ): void {
    if (this.registered.has(queue.name)) {
      throw new InternalError(`Queue "${queue.name}" is registered twice`);
    }
    this.registered.set(queue.name, {
      queue,
      handler,
      source,
    } as unknown as Registered);
  }

  registrations(): QueueRegistration[] {
    return [...this.registered.values()];
  }

  startWorkers(): void {
    for (const name of Object.keys(env.QUEUE_CONCURRENCY)) {
      if (this.registered.has(name)) continue;
      this.logger.warn({ queue: name }, "QUEUE_CONCURRENCY names no queue");
    }
    for (const registration of this.registered.values()) {
      this.workers.push(this.startWorker(registration));
    }
  }

  async add<T>(queue: QueueDefinition<T>, data: T, delayMs = 0): Promise<void> {
    const key = queue.key(data);
    if (queue.mode === "once") {
      return this.addJob(queue, data, { jobId: key, delay: delayMs });
    }
    if (delayMs > WAKE_LATER_MS) {
      const second = Math.ceil((Date.now() + delayMs) / 1000);
      return this.addJob(queue, data, {
        jobId: `later-${second}-${key}`,
        delay: second * 1000 - Date.now(),
      });
    }
    await this.addJob(queue, data, {
      delay: Math.max(delayMs, WAKE_DELAY_MS),
      deduplication: { id: key, ttl: WAKE_WINDOW_MS },
    });
  }

  async addMissing<T>(queue: QueueDefinition<T>, data: T): Promise<void> {
    const key = queue.key(data);
    await this.addJob(queue, data, {
      jobId: queue.mode === "once" ? key : `sweep-${key}`,
    });
  }

  async announce<T>(
    queue: QueueDefinition<T>,
    data: T,
    delayMs?: number,
  ): Promise<void> {
    try {
      await this.add(queue, data, delayMs);
    } catch (error) {
      this.logger.warn(
        { queue: queue.name, error: describeError(error).kind },
        "could not add a job; the sweep will",
      );
    }
  }

  async listFailed<T>(
    queue: QueueDefinition<T>,
    offset: number,
    limit: number,
  ): Promise<QueueFailure<T>[]> {
    const jobs = await this.withDeadline(
      this.open(queue.name).getFailed(offset, offset + limit - 1),
    );
    // Undefined when its data is gone. Its row is still pending, so the sweep
    // adds it again.
    return (jobs as (Job | undefined)[]).flatMap(
      (job) => (job && toFailure(queue, job)) ?? [],
    );
  }

  async forgetFailed(queueName: string, jobId: string): Promise<void> {
    await this.withDeadline(this.remove(queueName, jobId));
  }

  async getStatuses(): Promise<QueueStatus[] | null> {
    try {
      return await this.withDeadline(
        Promise.all(
          [...this.registered.keys()].map((name) => this.statusOf(name)),
        ),
      );
    } catch {
      return null;
    }
  }

  async shutdown(): Promise<void> {
    await Promise.all(this.workers.map((worker) => worker.close()));
    await Promise.all(this.saving);
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
  }

  private async addJob<T>(
    queue: QueueDefinition<T>,
    data: T,
    options: JobsOptions,
  ): Promise<void> {
    await this.withDeadline(
      this.open(queue.name).add(queue.name, data, {
        ...options,
        attempts: queue.attempts,
        backoff: { type: "custom" },
        // It frees the key: a row that is pending again can be added again.
        removeOnComplete: true,
        removeOnFail: { age: FAILED_JOB_DAYS * 24 * 60 * 60 },
      }),
    );
  }

  private async remove(queueName: string, jobId: string): Promise<void> {
    const job = await this.open(queueName).getJob(jobId);
    if (job && (await job.isFailed())) await job.remove();
  }

  private open(name: string): Queue {
    const existing = this.queues.get(name);
    if (existing) return existing;
    const queue = new Queue(name, { connection: producerConnection() });
    // Without a listener, a connection error ends the process.
    queue.on("error", (error) => this.connectionFailed(name, error));
    // It rejects when it is closed before it connects, and `add` reports that.
    queue.waitUntilReady().catch(() => undefined);
    this.queues.set(name, queue);
    return queue;
  }

  private startWorker({ queue, handler, source }: Registered): Worker {
    const { name } = queue;
    const worker = new Worker(
      name,
      (job: Job) => this.process(queue, handler, job),
      {
        connection: workerConnection(),
        concurrency: env.QUEUE_CONCURRENCY[name] ?? queue.concurrency,
        ...(queue.limiter && {
          limiter: {
            max: queue.limiter.max,
            duration: queue.limiter.durationMs,
          },
        }),
        settings: {
          // Half of it is random, so what failed together does not come back
          // together.
          backoffStrategy: (attempt: number) => {
            const wait = Math.min(
              queue.backoffMs * 2 ** (attempt - 1),
              MAX_BACKOFF_MS,
            );
            return Math.round(wait * (0.5 + Math.random() / 2));
          },
        },
      },
    );
    worker.on("completed", (job) =>
      this.logger.debug({ queue: name, jobId: job.id }, "job completed"),
    );
    worker.on("failed", (job, error) => {
      const failure = job && toFailure(queue, job);
      this.logger[failure ? "error" : "warn"](
        {
          queue: name,
          jobId: job?.id,
          attempt: job?.attemptsMade,
          error: error.message,
        },
        failure ? "job failed for good" : "job failed",
      );
      if (failure) this.failed(source, failure, error);
    });
    worker.on("error", (error) => this.connectionFailed(name, error));
    worker.on("stalled", (jobId) =>
      this.logger.warn({ queue: name, jobId }, "job stalled; it runs again"),
    );
    return worker;
  }

  private async process(
    queue: QueueDefinition<unknown>,
    handler: QueueHandler<unknown>,
    job: Job,
  ): Promise<void> {
    try {
      const parsed = queue.schema.safeParse(job.data);
      if (!parsed.success) throw new PermanentError("Invalid job data");
      await handler({ data: parsed.data });
    } catch (error) {
      // Redis keeps the text of the error, so it gets only what can be stored.
      const text = formatJobError(describeError(error));
      throw Object.assign(
        error instanceof PermanentError
          ? new UnrecoverableError(text)
          : new Error(text), // not an API error: it only goes to BullMQ
        { cause: error },
      );
    }
  }

  /** The job will not run again: an attempt that can be repeated has no
   *  `finishedOn`, however many are left. */
  private failed(
    source: WorkSource<unknown>,
    failure: QueueFailure,
    error: Error,
  ): void {
    errorReporter.notify(toReportableError(error.cause ?? error), (event) => {
      event.severity = "error";
      event.addMetadata("queue", {
        queue: failure.queue,
        key: failure.key,
        attempts: failure.attempts,
      });
    });
    const saving = source
      .fail(failure)
      .then(() => this.forgetFailed(failure.queue, failure.jobId!))
      .catch((reason: unknown) => {
        this.logger.error(
          { queue: failure.queue, error: describeError(reason).kind },
          "could not save a dead letter; it will be reconciled",
        );
      })
      .finally(() => this.saving.delete(saving));
    this.saving.add(saving);
  }

  private async statusOf(name: string): Promise<QueueStatus> {
    const queue = this.open(name);
    const [counts, workers, [waiting], [prioritized]] = await Promise.all([
      queue.getJobCounts(
        "waiting",
        "prioritized",
        "active",
        "delayed",
        "failed",
      ),
      queue.getWorkersCount(),
      queue.getWaiting(0, 0),
      queue.getPrioritized(0, 0),
    ]);
    const oldest = [waiting, prioritized]
      // A delayed job waits only from when its delay ended.
      .flatMap((job) => (job ? [job.timestamp + (job.delay ?? 0)] : []))
      .sort((a, b) => a - b)[0];
    return {
      name,
      waiting: (counts["waiting"] ?? 0) + (counts["prioritized"] ?? 0),
      active: counts["active"] ?? 0,
      delayed: counts["delayed"] ?? 0,
      failed: counts["failed"] ?? 0,
      workers,
      oldestWaitingMs:
        oldest === undefined ? null : Math.max(Date.now() - oldest, 0),
    };
  }

  /** BullMQ waits for its first connection, whatever the options say. */
  private async withDeadline<R>(work: Promise<R>): Promise<R> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new ServiceUnavailableError("Redis did not answer")),
        PRODUCER_TIMEOUT_MS,
      );
    });
    // It can still fail after the deadline, when nobody listens any more.
    work.catch(() => undefined);
    try {
      return await Promise.race([work, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** While Redis is down, there is an error for every attempt to connect. */
  private connectionFailed(name: string, error: Error): void {
    this.logger.error(
      { queue: name, error: describeError(error).kind },
      "queue connection error",
    );
    const now = Date.now();
    if (now - (this.reportedAt.get(name) ?? 0) < REPORT_WINDOW_MS) return;
    this.reportedAt.set(name, now);
    errorReporter.notify(error, (event) => {
      event.severity = "error";
      event.addMetadata("queue", { queue: name });
    });
  }
}

function toFailure<T>(
  queue: QueueDefinition<T>,
  job: Job,
): QueueFailure<T> | null {
  if (!job.finishedOn) return null;
  const parsed = queue.schema.safeParse(job.data);
  const { kind, message } = parseJobError(job.failedReason);
  return {
    queue: queue.name,
    jobId: job.id!,
    // With invalid data there is no row to point to, only the job.
    key: parsed.success ? queue.key(parsed.data) : job.id!,
    data: job.data as unknown,
    work: parsed.success ? parsed.data : null,
    errorKind: kind,
    errorMessage: message,
    attempts: job.attemptsMade,
    failedAt: new Date(job.finishedOn),
  };
}
