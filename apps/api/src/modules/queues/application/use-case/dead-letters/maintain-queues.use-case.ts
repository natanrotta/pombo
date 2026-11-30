import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type {
  IQueueProvider,
  QueueRegistration,
} from "@shared/provider/queue-provider.interface";

const BATCH = 100;
/** Enough for an outage, and little enough for one run. */
const MAX_BATCHES = 20;
const MAX_PENDING = 5000;
/** The job of a redrive may still be running. */
const SETTLE_AFTER_MS = 60_000;

/**
 * Keeps the promise of the queues: every row that waits gets processed, or ends
 * in the dead letters. Every step can be repeated, so several workers can run
 * it, and it continues where a crash stopped it. Use one instance for every
 * run: it remembers which dead letters it checked last.
 */
@injectable()
export class MaintainQueuesUseCase {
  private lastChecked = "";

  constructor(
    @inject(DI_TOKENS.QueueProvider)
    private readonly queues: IQueueProvider,
    @inject(DI_TOKENS.DeadLettersRepository)
    private readonly deadLetters: IDeadLettersRepository,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(): Promise<void> {
    for (const registration of this.queues.registrations()) {
      const { name } = registration.queue;
      await this.attempt("reconcile", name, () => this.reconcile(registration));
      await this.attempt("sweep", name, () => this.sweep(registration));
    }
    await this.attempt("redrive", null, () => this.redrive());
    await this.attempt("settle", null, () => this.settle());
  }

  /** Failures that only Redis has, because the database was down when they
   *  happened. Before the sweep, which would find their rows still pending. */
  private async reconcile({ queue, source }: QueueRegistration): Promise<void> {
    // Skips the ones that could not be saved this time either.
    let skipped = 0;
    for (let batch = 0; batch < MAX_BATCHES; batch++) {
      const failures = await this.queues.listFailed(queue, skipped, BATCH);
      for (const failure of failures) {
        skipped++;
        await this.attempt("reconcile", queue.name, async () => {
          await source.fail(failure);
          await this.queues.forgetFailed(queue.name, failure.jobId!);
          skipped--;
        });
      }
      // A page can be short: not every job in it can be read.
      if (failures.length === 0) return;
    }
  }

  /** Rows that no job may be carrying: it was never added, or Redis lost it.
   *  Adding one that exists changes nothing. */
  private async sweep({ queue, source }: QueueRegistration): Promise<void> {
    const now = new Date();
    for (const { data, since } of await source.claimPending(now, MAX_PENDING)) {
      const waited = since ? now.getTime() - since.getTime() : 0;
      if (queue.stuckAfterMs === undefined || waited < queue.stuckAfterMs) {
        // It rejects when Redis is down, and then the others would only wait.
        await this.queues.addMissing(queue, data);
        continue;
      }
      // The stuck ones come first: one that cannot be saved must not keep the
      // others from being added.
      await this.attempt("sweep", queue.name, () =>
        source.fail({
          queue: queue.name,
          jobId: null,
          key: queue.key(data),
          data,
          work: data,
          errorKind: "stuck",
          errorMessage: "It waited for too long",
          attempts: 0,
          failedAt: now,
        }),
      );
    }
  }

  private async redrive(): Promise<void> {
    // The others wait for a process that has their queue, without taking the
    // place of these.
    const queues = this.queues.registrations().map(({ queue }) => queue.name);
    const letters = await this.deadLetters.listRedriveRequests(queues, BATCH);
    for (const letter of letters) {
      await this.attempt("redrive", letter.queue, async () => {
        const now = new Date();
        const found = this.find(letter.queue);
        if (!found) return;
        const { queue, source } = found;
        const data = queue.schema.safeParse(letter.data);
        if (!data.success || !(await source.reopen(data.data))) {
          await this.deadLetters.discard(letter, "It cannot run again", now);
          return;
        }
        // First the old job, or the new one would be ignored.
        await this.queues.forgetFailed(queue.name, queue.key(data.data));
        await this.queues.add(queue, data.data);
        await this.deadLetters.markRedriven(letter.id, now);
      });
    }
  }

  /** Closes the ones whose work is over: redriven, or done by a later job. */
  private async settle(): Promise<void> {
    const now = new Date();
    const letters = await this.deadLetters.listUnsettled(
      new Date(now.getTime() - SETTLE_AFTER_MS),
      this.lastChecked,
      BATCH,
    );
    this.lastChecked = letters.length < BATCH ? "" : letters.at(-1)!.id;
    for (const letter of letters) {
      await this.attempt("settle", letter.queue, async () => {
        const found = this.find(letter.queue);
        const data = found?.queue.schema.safeParse(letter.data);
        if (!found || !data?.success) return;
        switch (await found.source.stateOf(data.data)) {
          case "done":
            return this.deadLetters.resolve(letter, now);
          case "gone":
            return this.deadLetters.discard(letter, "It was deleted", now);
          case "pending":
          case "failed":
            return;
        }
      });
    }
  }

  private find(name: string): QueueRegistration | undefined {
    return this.queues.registrations().find(({ queue }) => queue.name === name);
  }

  /** One queue, or one letter, must not stop the others. */
  private async attempt(
    step: string,
    queue: string | null,
    work: () => Promise<void>,
  ): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.error(
        {
          step,
          queue,
          error: error instanceof Error ? error.name : "unknown",
        },
        "queue maintenance failed",
      );
    }
  }
}
