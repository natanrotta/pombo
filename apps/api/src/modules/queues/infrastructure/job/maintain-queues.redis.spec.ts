import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { z } from "zod";
import { prisma } from "@core/database/prisma/prisma-client";
import { recordDeadLetter } from "@core/database/record-dead-letter";
import { BullMQQueueProvider } from "@core/provider/queue/bullmq-queue-provider";
import { producerConnection } from "@core/provider/queue/queue-connection";
import { MaintainQueuesUseCase } from "@modules/queues/application/use-case/dead-letters";
import { PrismaDeadLettersRepository } from "@modules/queues/infrastructure/repository/prisma-dead-letters.repository";
import { PermanentError } from "@shared/error";
import type {
  QueueDefinition,
  WorkSource,
  WorkState,
} from "@shared/provider/queue-provider.interface";
import { noTestDatabase } from "@test/database";
import { mockLoggerProvider } from "@test/mocks";

vi.mock("@core/service/error-reporter", () => ({
  errorReporter: { notify: vi.fn() },
}));

type Data = { id: string };

// Needs both API_TEST_DATABASE_URL and API_TEST_REDIS, and both disposable.
describe.skipIf(noTestDatabase || !process.env["API_TEST_REDIS"])(
  "The queues and their dead letters (Postgres and Redis)",
  () => {
    const logger = mockLoggerProvider();
    const deadLetters = new PrismaDeadLettersRepository();
    const handler = vi.fn<(id: string) => Promise<void>>();
    let provider: BullMQQueueProvider;
    let maintenance: MaintainQueuesUseCase;
    let queue: QueueDefinition<Data>;
    /** The rows behind the queue. */
    let work: Map<string, WorkState>;
    let isDatabaseDown: boolean;

    const source: WorkSource<Data> = {
      claimPending: async () =>
        [...work]
          .filter(([, state]) => state === "pending")
          .map(([id]) => ({ data: { id }, since: null })),
      fail: async (failure) => {
        if (isDatabaseDown) throw new Error("database down");
        await prisma.$transaction(async (tx) => {
          if (!(await recordDeadLetter(tx, failure))) return;
          const id = failure.work?.id;
          if (id !== undefined && work.get(id) === "pending") {
            work.set(id, "failed");
          }
        });
      },
      reopen: async ({ id }) => {
        if (work.get(id) === "failed") work.set(id, "pending");
        return work.get(id) === "pending";
      },
      stateOf: async ({ id }) => work.get(id) ?? "gone",
    };

    const raw = async <R>(use: (queue: Queue) => Promise<R>): Promise<R> => {
      const inspected = new Queue(queue.name, {
        connection: { ...producerConnection(), enableOfflineQueue: true },
      });
      try {
        return await use(inspected);
      } finally {
        await inspected.close();
      }
    };
    const failedJobs = () => raw((inspected) => inspected.getFailedCount());
    const letter = () =>
      prisma.queue_dead_letter.findFirst({ where: { queue: queue.name } });
    const until = (check: () => Promise<void> | void) =>
      vi.waitFor(check, { timeout: 5000, interval: 20 });
    /** Adds the work, as whoever saves its row does. */
    const start = async (id: string) => {
      work.set(id, "pending");
      await provider.announce(queue, { id });
    };
    /** Lets a redrive be settled without waiting for the real time. */
    const age = () =>
      prisma.queue_dead_letter.updateMany({
        where: { queue: queue.name },
        data: { redriven_at: new Date(Date.now() - 3_600_000) },
      });

    beforeEach(() => {
      vi.clearAllMocks();
      handler.mockReset();
      handler.mockImplementation(async (id) => void work.set(id, "done"));
      work = new Map();
      isDatabaseDown = false;
      queue = {
        name: `spec-${randomUUID()}`,
        schema: z.object({ id: z.string() }),
        key: ({ id }) => id,
        mode: "once",
        concurrency: 5,
        attempts: 2,
        backoffMs: 10,
      };
      provider = new BullMQQueueProvider(logger);
      provider.register(queue, ({ data }) => handler(data.id), source);
      maintenance = new MaintainQueuesUseCase(provider, deadLetters, logger);
    });
    afterEach(async () => {
      await provider.shutdown();
      await raw((inspected) => inspected.obliterate({ force: true }));
      await prisma.queue_dead_letter.deleteMany({
        where: { queue: queue.name },
      });
    });

    it("work that runs out of attempts ends in the dead letters, and leaves Redis", async () => {
      handler.mockRejectedValue(new Error("broken: 5511999990000"));
      provider.startWorkers();
      await start("a");
      await until(async () => {
        expect(await letter()).toMatchObject({
          job_id: "a",
          data: { id: "a" },
          status: "OPEN",
          attempts: 2,
        });
        expect(await failedJobs()).toBe(0);
      });
      expect(handler).toHaveBeenCalledTimes(2);
      expect(work.get("a")).toBe("failed");
      // Nothing that a person wrote.
      expect(JSON.stringify(await letter())).not.toContain("5511999990000");

      // Nothing brings it back by itself.
      await maintenance.execute();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(handler).toHaveBeenCalledTimes(2);
      expect((await letter())!.status).toBe("OPEN");
    });

    it("a failure that could not be saved stays in Redis until it is", async () => {
      handler.mockRejectedValue(new PermanentError("broken"));
      isDatabaseDown = true;
      provider.startWorkers();
      await Promise.all(["a", "b", "c"].map(start));
      await until(async () => expect(await failedJobs()).toBe(3));
      await until(() => expect(logger.error).toHaveBeenCalled());
      expect(await letter()).toBeNull();

      await maintenance.execute();
      expect(await failedJobs()).toBe(3);
      expect([...work.values()]).toEqual(["pending", "pending", "pending"]);

      isDatabaseDown = false;
      await maintenance.execute();
      expect(await failedJobs()).toBe(0);
      const saved = await deadLetters.list({ queue: queue.name }, 10);
      expect(saved.map(({ key }) => key).sort()).toEqual(["a", "b", "c"]);
      expect([...work.values()]).toEqual(["failed", "failed", "failed"]);
      // The sweep of those runs did not process any of them again.
      expect(handler).toHaveBeenCalledTimes(3);
    });

    it("a redrive processes it again, and then it is resolved", async () => {
      handler.mockRejectedValueOnce(new PermanentError("broken"));
      provider.startWorkers();
      await start("a");
      await until(() => expect(work.get("a")).toBe("failed"));

      expect(await deadLetters.requestRedrive({ queue: queue.name })).toBe(1);
      await maintenance.execute();
      await until(() => expect(work.get("a")).toBe("done"));
      expect(handler).toHaveBeenCalledTimes(2);
      expect(await letter()).toMatchObject({
        status: "REDRIVEN",
        redrive_count: 1,
      });

      // Too soon to be sure. Later, it is.
      await maintenance.execute();
      expect((await letter())!.status).toBe("REDRIVEN");
      await prisma.queue_dead_letter.updateMany({
        where: { queue: queue.name },
        data: { last_failed_at: new Date(Date.now() - 3_600_000) },
      });
      await age();
      await until(async () => {
        // Other letters may come first, a page at a time.
        await maintenance.execute();
        expect((await letter())!.status).toBe("RESOLVED");
      });
      expect(handler).toHaveBeenCalledTimes(2);
    });

    it("a redrive works even if Redis still has the old job", async () => {
      handler.mockRejectedValueOnce(new PermanentError("broken"));
      const forget = vi
        .spyOn(provider, "forgetFailed")
        .mockRejectedValueOnce(new Error("Redis did not answer"));
      provider.startWorkers();
      await start("a");
      await until(() => expect(work.get("a")).toBe("failed"));
      await until(() => expect(forget).toHaveBeenCalledTimes(1));
      expect(await failedJobs()).toBe(1);

      await deadLetters.requestRedrive({ queue: queue.name });
      await maintenance.execute();
      await until(() => expect(work.get("a")).toBe("done"));
      // The old failure, read once more, did not undo the redrive.
      expect((await letter())!.status).toBe("REDRIVEN");
      expect(await failedJobs()).toBe(0);
    });

    it("one that fails again after a redrive opens the same letter", async () => {
      handler.mockRejectedValue(new PermanentError("broken"));
      provider.startWorkers();
      await start("a");
      await until(() => expect(work.get("a")).toBe("failed"));
      const first = (await letter())!;

      await deadLetters.requestRedrive({ queue: queue.name });
      await maintenance.execute();
      await until(async () => {
        const again = (await letter())!;
        expect(again.status).toBe("OPEN");
        expect(again.id).toBe(first.id);
        expect(again.last_failed_at.getTime()).toBeGreaterThan(
          first.last_failed_at.getTime(),
        );
      });
      expect(handler).toHaveBeenCalledTimes(2);
      await until(() => expect(work.get("a")).toBe("failed"));
    });

    it("losing everything in Redis loses no work", async () => {
      const ids = Array.from({ length: 20 }, (_, index) => `w-${index}`);
      await Promise.all(ids.map(start));
      await raw((inspected) => inspected.obliterate({ force: true }));
      expect((await provider.getStatuses())![0]).toMatchObject({ waiting: 0 });

      provider.startWorkers();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(handler).not.toHaveBeenCalled();

      await maintenance.execute();
      await until(() =>
        expect([...work.values()].every((state) => state === "done")).toBe(
          true,
        ),
      );
      expect(handler).toHaveBeenCalledTimes(ids.length);
    });

    it("sweeping what is already queued adds nothing", async () => {
      await start("a");
      await maintenance.execute();
      await maintenance.execute();
      expect((await provider.getStatuses())![0]).toMatchObject({ waiting: 1 });
    });
  },
);
