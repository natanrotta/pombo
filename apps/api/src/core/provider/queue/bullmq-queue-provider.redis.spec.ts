import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import { z } from "zod";
import { PermanentError } from "@shared/error";
import type {
  QueueDefinition,
  QueueFailure,
  WorkSource,
} from "@shared/provider/queue-provider.interface";
import { BullMQQueueProvider } from "./bullmq-queue-provider";
import { producerConnection } from "./queue-connection";

const { notify, connection } = vi.hoisted(() => ({
  notify: vi.fn(),
  connection: { port: undefined as number | undefined },
}));
vi.mock("@core/service/error-reporter", () => ({ errorReporter: { notify } }));
vi.mock("./queue-connection", async (importOriginal) => {
  const real = await importOriginal<typeof import("./queue-connection")>();
  const withPort = <T extends object>(options: T): T =>
    connection.port ? { ...options, port: connection.port } : options;
  return {
    producerConnection: () => withPort(real.producerConnection()),
    workerConnection: () => withPort(real.workerConnection()),
  };
});

type Data = { id: string };

// Needs a real, disposable Redis: API_TEST_REDIS=host:port
describe.skipIf(!process.env["API_TEST_REDIS"])("BullMQQueueProvider", () => {
  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };
  const providers: BullMQQueueProvider[] = [];
  let failures: QueueFailure<Data>[];
  let source: WorkSource<Data>;
  let queue: QueueDefinition<Data>;

  const create = (): BullMQQueueProvider => {
    const provider = new BullMQQueueProvider(logger);
    providers.push(provider);
    return provider;
  };
  const raw = async <R>(use: (queue: Queue) => Promise<R>): Promise<R> => {
    const inspected = new Queue(queue.name, {
      connection: {
        ...producerConnection(),
        enableOfflineQueue: true,
      },
    });
    try {
      return await use(inspected);
    } finally {
      await inspected.close();
    }
  };

  beforeEach(() => {
    vi.clearAllMocks();
    connection.port = undefined;
    failures = [];
    source = {
      claimPending: async () => [],
      fail: async (failure) => void failures.push(failure),
      reopen: async () => true,
      stateOf: async () => "done",
    };
    queue = {
      name: `spec-${randomUUID()}`,
      schema: z.object({ id: z.string() }),
      key: ({ id }) => id,
      mode: "once",
      concurrency: 5,
      attempts: 3,
      backoffMs: 10,
    };
  });

  afterEach(async () => {
    await Promise.all(providers.splice(0).map((each) => each.shutdown()));
    connection.port = undefined;
    await raw((inspected) => inspected.obliterate({ force: true }));
  });

  it("tries again until it works", async () => {
    const provider = create();
    let runs = 0;
    provider.register(
      queue,
      async () => {
        if (++runs < 3) throw new Error("not yet");
      },
      source,
    );
    provider.startWorkers();
    await provider.add(queue, { id: "a" });

    await vi.waitFor(() => expect(runs).toBe(3));
    expect(failures).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("the last failure is saved, reported, and then leaves Redis", async () => {
    const provider = create();
    provider.register(
      queue,
      async () => {
        throw new TypeError("segredo");
      },
      source,
    );
    provider.startWorkers();
    await provider.add(queue, { id: "a" });

    await vi.waitFor(() => expect(failures).toHaveLength(1));
    expect(failures[0]).toMatchObject({
      queue: queue.name,
      key: "a",
      data: { id: "a" },
      errorKind: "TypeError",
      attempts: 3,
    });
    expect(JSON.stringify(failures[0])).not.toContain("segredo");
    expect(notify).toHaveBeenCalledTimes(1);
    const reported = notify.mock.calls[0]![0] as Error;
    expect(reported.name).toBe("TypeError");
    expect(`${reported.message}${reported.stack}`).not.toContain("segredo");
    await vi.waitFor(async () =>
      expect(await provider.listFailed(queue, 0, 10)).toEqual([]),
    );
  });

  it("a permanent error ends at the first attempt, and is reported too", async () => {
    const provider = create();
    const handler = vi.fn(async () => {
      throw new PermanentError("It cannot be read");
    });
    provider.register(queue, handler, source);
    provider.startWorkers();
    await provider.add(queue, { id: "a" });

    await vi.waitFor(() => expect(failures).toHaveLength(1));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(failures[0]).toMatchObject({
      errorMessage: "It cannot be read",
      attempts: 1,
    });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("invalid data also becomes a dead letter", async () => {
    const provider = create();
    const handler = vi.fn();
    provider.register(queue, handler, source);
    provider.startWorkers();
    await raw((inspected) =>
      inspected.add("x", { wrong: 1 }, { jobId: "odd", attempts: 3 }),
    );

    await vi.waitFor(() => expect(failures).toHaveLength(1));
    expect(failures[0]).toMatchObject({
      key: "odd",
      data: { wrong: 1 },
      work: null,
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("keeps a failure that could not be saved, until it is forgotten", async () => {
    const provider = create();
    const fail = vi.fn().mockRejectedValue(new Error("the database is down"));
    provider.register(
      queue,
      async () => {
        throw new PermanentError("no");
      },
      { ...source, fail },
    );
    provider.startWorkers();
    await provider.add(queue, { id: "a" });
    await vi.waitFor(() => expect(fail).toHaveBeenCalled());

    const [kept] = await provider.listFailed(queue, 0, 10);
    expect(kept).toMatchObject({ key: "a", jobId: "a", errorMessage: "no" });

    // A new job with its id is ignored until then.
    await provider.add(queue, { id: "a" });
    expect((await provider.getStatuses())![0]!.waiting).toBe(0);
    await provider.forgetFailed(queue.name, "a");
    expect(await provider.listFailed(queue, 0, 10)).toEqual([]);
  });

  it("once: a key that is done can be added again", async () => {
    const provider = create();
    const handler = vi.fn();
    provider.register(queue, handler, source);
    await provider.add(queue, { id: "a" });
    await provider.add(queue, { id: "a" });
    provider.startWorkers();
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    await vi.waitFor(async () => {
      await provider.add(queue, { id: "a" });
      expect(handler.mock.calls.length).toBeGreaterThan(1);
    });
  });

  it("wake: jobs that wait for the same moment become one", async () => {
    queue = { ...queue, mode: "wake" };
    const provider = create();
    const start = Date.now();
    const cycles: number[] = [];
    let isOver = false;
    provider.register(
      queue,
      async ({ data }) => {
        // As the outbox does while a message waits for its next attempt.
        const cycle = Math.floor((Date.now() - start) / 1000);
        cycles.push(cycle);
        if (isOver) return;
        const wait = start + (cycle + 1) * 1000 - Date.now();
        await provider.announce(queue, data, wait);
      },
      source,
    );
    provider.startWorkers();
    for (let i = 0; i < 5; i++) {
      await provider.add(queue, { id: "a" });
      await new Promise((resolve) => setTimeout(resolve, 130));
    }
    const inCycle = (wanted: number) =>
      cycles.filter((cycle) => cycle === wanted).length;
    await vi.waitFor(() => expect(inCycle(3)).toBeGreaterThan(0), 5000);
    isOver = true;

    expect(inCycle(0)).toBeGreaterThan(2);
    expect(inCycle(2)).toBe(1);
  }, 10_000);

  it("wake: sweeping a queue that is behind adds nothing twice", async () => {
    queue = { ...queue, mode: "wake" };
    const provider = create();
    provider.register(queue, vi.fn(), source);
    for (let sweep = 0; sweep < 3; sweep++) {
      await provider.addMissing(queue, { id: "a" });
      await provider.addMissing(queue, { id: "b" });
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const [status] = (await provider.getStatuses())!;
    expect(status!.waiting + status!.delayed).toBe(2);
    // It never takes the place of a real call.
    await provider.add(queue, { id: "a" });
    const [after] = (await provider.getStatuses())!;
    expect(after!.waiting + after!.delayed).toBe(3);
  });

  it("wake: what waits for the same later moment is one job", async () => {
    queue = { ...queue, mode: "wake" };
    const provider = create();
    provider.register(queue, vi.fn(), source);
    // In the middle of a second, far from where it changes.
    const at = Math.ceil(Date.now() / 1000) * 1000 + 60_500;
    for (let call = 0; call < 4; call++) {
      await provider.add(queue, { id: "a" }, at - Date.now());
      await new Promise((resolve) => setTimeout(resolve, 130));
    }
    expect((await provider.getStatuses())![0]!.delayed).toBe(1);
    // Another moment is another job: an earlier one must not wait for it.
    await provider.add(queue, { id: "a" }, 10_000);
    expect((await provider.getStatuses())![0]!.delayed).toBe(2);
  });

  it("wake: calls together are one job, and one during a job is not lost", async () => {
    queue = { ...queue, mode: "wake" };
    const provider = create();
    let release = (): void => {};
    const handler = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<void>((resolve) => (release = resolve)),
      )
      .mockResolvedValue(undefined);
    provider.register(queue, handler, source);
    provider.startWorkers();

    await Promise.all([1, 2, 3].map(() => provider.add(queue, { id: "a" })));
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    await provider.add(queue, { id: "a" });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(2));
    release();
  });

  it("fails soon when Redis is down, and announcing never fails", async () => {
    connection.port = 1; // nothing listens there
    const provider = create();
    const startedAt = Date.now();
    await expect(provider.add(queue, { id: "a" })).rejects.toThrow();
    await expect(
      provider.announce(queue, { id: "a" }),
    ).resolves.toBeUndefined();
    provider.register(queue, vi.fn(), source);
    expect(await provider.getStatuses()).toBeNull();
    expect(Date.now() - startedAt).toBeLessThan(8000);
  }, 15_000);

  it("a shutdown waits for the job in progress and for its failure", async () => {
    const provider = create();
    let started = false;
    provider.register(
      queue,
      async () => {
        started = true;
        await new Promise((resolve) => setTimeout(resolve, 300));
        throw new PermanentError("late");
      },
      source,
    );
    provider.startWorkers();
    await provider.add(queue, { id: "a" });
    await vi.waitFor(() => expect(started).toBe(true));

    providers.pop();
    await provider.shutdown();
    expect(failures).toHaveLength(1);
  });

  it("another worker takes over a job whose worker died", async () => {
    const provider = create();
    const handler = vi.fn();
    provider.register(queue, handler, source);
    // A job that is active, with no lock: what a crash leaves behind.
    await raw(async (inspected) => {
      await inspected.add("x", { id: "a" }, { jobId: "a", attempts: 3 });
      const client = (await inspected.client) as unknown as Redis;
      await client.rpoplpush(
        inspected.toKey("wait"),
        inspected.toKey("active"),
      );
      await client.sadd(inspected.toKey("stalled"), "a");
    });
    provider.startWorkers();
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1), {
      timeout: 40_000,
      interval: 500,
    });
  }, 45_000);

  it("reports what waits and who works", async () => {
    const provider = create();
    provider.register(queue, vi.fn(), source);
    await provider.add(queue, { id: "a" });
    await provider.add(queue, { id: "b" }, 60_000);

    const [status] = (await provider.getStatuses())!;
    expect(status).toMatchObject({
      name: queue.name,
      waiting: 1,
      delayed: 1,
      failed: 0,
      workers: 0,
    });
    expect(status!.oldestWaitingMs).toBeGreaterThanOrEqual(0);
  });

  it("refuses to register a queue twice", () => {
    const provider = create();
    provider.register(queue, vi.fn(), source);
    expect(() => provider.register(queue, vi.fn(), source)).toThrow(/twice/);
  });
});
