import { z } from "zod";
import { makeDeadLetter } from "@modules/queues/test/dead-letter.factory";
import { mockDeadLettersRepository } from "@modules/queues/test/mock-dead-letters.repository";
import type {
  QueueDefinition,
  QueueFailure,
  WorkSource,
  WorkState,
} from "@shared/provider/queue-provider.interface";
import { mockLoggerProvider, mockQueueProvider } from "@test/mocks";
import { MaintainQueuesUseCase } from "./maintain-queues.use-case";

type Data = { id: string };

const mockSource = () => ({
  claimPending: vi.fn<WorkSource<Data>["claimPending"]>().mockResolvedValue([]),
  fail: vi.fn<WorkSource<Data>["fail"]>(),
  reopen: vi.fn<WorkSource<Data>["reopen"]>().mockResolvedValue(true),
  stateOf: vi.fn<WorkSource<Data>["stateOf"]>().mockResolvedValue("pending"),
});

describe("MaintainQueuesUseCase", () => {
  const now = new Date("2025-01-01T12:00:00Z");
  const logger = mockLoggerProvider();
  let queues: ReturnType<typeof mockQueueProvider>;
  let deadLetters: ReturnType<typeof mockDeadLettersRepository>;
  let source: ReturnType<typeof mockSource>;
  let sut: MaintainQueuesUseCase;

  const defineQueue = (
    overrides: Partial<QueueDefinition<Data>> = {},
  ): QueueDefinition<Data> => ({
    name: "spec",
    schema: z.object({ id: z.string() }),
    key: ({ id }) => `key-${id}`,
    mode: "once",
    concurrency: 1,
    attempts: 3,
    backoffMs: 10,
    ...overrides,
  });
  const queue = defineQueue();
  const failure = (id: string, queueName = "spec"): QueueFailure<Data> => ({
    queue: queueName,
    jobId: `job-${id}`,
    key: `key-${id}`,
    data: { id },
    work: { id },
    errorKind: "Error",
    errorMessage: "broken",
    attempts: 3,
    failedAt: now,
  });
  const ago = (ms: number) => new Date(now.getTime() - ms);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now });
    queues = mockQueueProvider();
    deadLetters = mockDeadLettersRepository();
    source = mockSource();
    queues.registrations.mockReturnValue([{ queue, source }]);
    sut = new MaintainQueuesUseCase(queues, deadLetters, logger);
  });
  afterEach(() => vi.useRealTimers());

  describe("reconcile", () => {
    /** Redis: what is forgotten leaves the list. */
    const keepInRedis = (failures: QueueFailure<Data>[]) => {
      queues.listFailed.mockImplementation(
        async (_queue: unknown, offset: number, limit: number) =>
          failures.slice(offset, offset + limit),
      );
      queues.forgetFailed.mockImplementation(
        async (_queue: string, jobId: string) => {
          failures.splice(
            failures.findIndex((each) => each.jobId === jobId),
            1,
          );
        },
      );
      return failures;
    };

    it("saves what only Redis has, and only then forgets it", async () => {
      const left = keepInRedis([failure("a"), failure("b")]);
      const [first] = left;
      await sut.execute();
      expect(source.fail).toHaveBeenCalledWith(first);
      expect(left).toEqual([]);
      expect(source.fail.mock.invocationCallOrder[0]).toBeLessThan(
        queues.forgetFailed.mock.invocationCallOrder[0]!,
      );
      expect(logger.error).not.toHaveBeenCalled();
    });

    it("one that cannot be saved is kept, and does not stop the others", async () => {
      const poison = new Set(["3", "120"]);
      const left = keepInRedis(
        Array.from({ length: 250 }, (_, index) => failure(String(index))),
      );
      source.fail.mockImplementation(async ({ work }) => {
        if (poison.has(work!.id)) throw new Error("db down");
      });

      await sut.execute();

      expect(left.map(({ work }) => work!.id).sort()).toEqual(["120", "3"]);
      // Each one was tried once: it does not go around the same ones.
      expect(source.fail).toHaveBeenCalledTimes(250);
      expect(logger.error).toHaveBeenCalledTimes(2);

      poison.clear();
      await sut.execute();
      expect(left).toEqual([]);
    });

    it("stops after many, and continues on the next run", async () => {
      keepInRedis([]);
      queues.listFailed.mockResolvedValue(
        Array.from({ length: 100 }, (_, index) => failure(String(index))),
      );
      source.fail.mockRejectedValue(new Error("db down"));
      await sut.execute();
      expect(
        queues.listFailed.mock.calls.map(([, offset]) => offset as number),
      ).toEqual(Array.from({ length: 20 }, (_, batch) => batch * 100));
    });
  });

  describe("sweep", () => {
    it("adds again what nobody was told about, however long it waits", async () => {
      source.claimPending.mockResolvedValue([
        { data: { id: "a" }, since: null },
        { data: { id: "b" }, since: ago(3_600_000) },
      ]);
      await sut.execute();
      expect(source.claimPending).toHaveBeenCalledWith(now, expect.any(Number));
      expect(queues.addMissing.mock.calls).toEqual([
        [queue, { id: "a" }],
        [queue, { id: "b" }],
      ]);
      expect(source.fail).not.toHaveBeenCalled();
    });

    it("gives up on what waits for too long, if its queue has a limit", async () => {
      const limited = defineQueue({ stuckAfterMs: 1000 });
      queues.registrations.mockReturnValue([{ queue: limited, source }]);
      source.claimPending.mockResolvedValue([
        { data: { id: "stuck" }, since: ago(1000) },
        { data: { id: "recent" }, since: ago(999) },
        { data: { id: "normal" }, since: null },
      ]);
      await sut.execute();
      expect(source.fail.mock.calls).toEqual([
        [
          {
            queue: "spec",
            jobId: null,
            key: "key-stuck",
            data: { id: "stuck" },
            work: { id: "stuck" },
            errorKind: "stuck",
            errorMessage: expect.any(String) as string,
            attempts: 0,
            failedAt: now,
          },
        ],
      ]);
      expect(
        queues.addMissing.mock.calls.map(([, data]) => data as Data),
      ).toEqual([{ id: "recent" }, { id: "normal" }]);
    });

    it("a stuck one that cannot be saved does not hold back the others", async () => {
      const limited = defineQueue({ stuckAfterMs: 1000 });
      queues.registrations.mockReturnValue([{ queue: limited, source }]);
      source.claimPending.mockResolvedValue([
        { data: { id: "stuck" }, since: ago(5000) },
        { data: { id: "normal" }, since: ago(1) },
      ]);
      source.fail.mockRejectedValue(new Error("broken row"));
      await sut.execute();
      expect(queues.addMissing).toHaveBeenCalledWith(limited, { id: "normal" });
      expect(logger.error).toHaveBeenCalledTimes(1);
    });

    it("stops adding to a queue when Redis is down", async () => {
      source.claimPending.mockResolvedValue(
        ["a", "b"].map((id) => ({ data: { id }, since: null })),
      );
      queues.addMissing.mockRejectedValue(new Error("Redis did not answer"));
      await sut.execute();
      expect(queues.addMissing).toHaveBeenCalledTimes(1);
    });
  });

  describe("redrive", () => {
    const order = () =>
      [
        ["reopen", source.reopen],
        ["forget", queues.forgetFailed],
        ["add", queues.add],
        ["mark", deadLetters.markRedriven],
      ]
        .flatMap(([step, mock]) =>
          (mock as ReturnType<typeof vi.fn>).mock.invocationCallOrder.map(
            (at) => ({ step: step as string, at }),
          ),
        )
        .sort((a, b) => a.at - b.at)
        .map(({ step }) => step);

    const steps = ["reopen", "forget", "add", "mark"];

    it("opens the row, makes room for the new job, adds it and only then says so", async () => {
      const letter = makeDeadLetter({ data: { id: "a" } });
      deadLetters.listRedriveRequests.mockResolvedValue([letter]);
      await sut.execute();
      expect(order()).toEqual(steps);
      expect(source.reopen).toHaveBeenCalledWith({ id: "a" });
      expect(queues.forgetFailed).toHaveBeenCalledWith("spec", "key-a");
      expect(queues.add).toHaveBeenCalledWith(queue, { id: "a" });
      expect(deadLetters.markRedriven).toHaveBeenCalledWith(letter.id, now);
    });

    it.each(["reopen", "forget", "add", "mark"])(
      "a crash at %s leaves it requested, and the next run does it all again",
      async (failing) => {
        const letter = makeDeadLetter({ data: { id: "a" } });
        deadLetters.listRedriveRequests.mockResolvedValue([letter]);
        const mocks: Record<string, ReturnType<typeof vi.fn>> = {
          reopen: source.reopen,
          forget: queues.forgetFailed,
          add: queues.add,
          mark: deadLetters.markRedriven,
        };
        mocks[failing]!.mockRejectedValueOnce(new Error("crash"));

        await sut.execute();
        expect(order()).toEqual(steps.slice(0, steps.indexOf(failing) + 1));
        expect(deadLetters.discard).not.toHaveBeenCalled();

        vi.clearAllMocks();
        await sut.execute();
        expect(order()).toEqual(steps);
      },
    );

    it.each<[string, () => Data | string]>([
      [
        "its row must not run again",
        () => {
          source.reopen.mockResolvedValue(false);
          return { id: "a" };
        },
      ],
      ["its data is invalid", () => "invalid"],
    ])("discards it when %s", async (_why, prepare) => {
      const letter = makeDeadLetter({ data: prepare() });
      deadLetters.listRedriveRequests.mockResolvedValue([letter]);
      await sut.execute();
      expect(deadLetters.discard).toHaveBeenCalledWith(
        letter,
        expect.stringMatching(/./),
        now,
      );
      expect(queues.forgetFailed).not.toHaveBeenCalled();
      expect(queues.add).not.toHaveBeenCalled();
      expect(deadLetters.markRedriven).not.toHaveBeenCalled();
    });

    it("leaves alone the one of a queue it does not know, and one failure does not stop the others", async () => {
      const [unknown, broken, good] = [
        makeDeadLetter({ queue: "of-a-newer-version" }),
        makeDeadLetter({ data: { id: "broken" } }),
        makeDeadLetter({ data: { id: "good" } }),
      ];
      deadLetters.listRedriveRequests.mockResolvedValue([
        unknown,
        broken,
        good,
      ]);
      source.reopen.mockRejectedValueOnce(new Error("db down"));
      await sut.execute();
      expect(deadLetters.listRedriveRequests).toHaveBeenCalledWith(
        ["spec"],
        expect.any(Number),
      );
      expect(deadLetters.discard).not.toHaveBeenCalled();
      expect(deadLetters.markRedriven.mock.calls.map(([id]) => id)).toEqual([
        good.id,
      ]);
    });
  });

  describe("settle", () => {
    const ended = () => ({
      resolved: deadLetters.resolve.mock.calls.map(([letter]) => letter.key),
      discarded: deadLetters.discard.mock.calls.map(([letter]) => letter.key),
    });

    it("closes only what is over", async () => {
      const states: Record<string, WorkState> = {
        done: "done",
        gone: "gone",
        pending: "pending",
        failed: "failed",
      };
      source.stateOf.mockImplementation(async ({ id }) => states[id]!);
      const letters = Object.keys(states).map((key) => makeDeadLetter({ key }));
      deadLetters.listUnsettled.mockResolvedValue(letters);

      await sut.execute();

      expect(ended()).toEqual({ resolved: ["done"], discarded: ["gone"] });
      expect(deadLetters.resolve).toHaveBeenCalledWith(letters[0], now);
      expect(deadLetters.discard).toHaveBeenCalledWith(
        letters[1],
        expect.stringMatching(/./),
        now,
      );
      // The job of a redrive may still be running.
      const [before] = deadLetters.listUnsettled.mock.calls[0]!;
      expect(now.getTime() - before.getTime()).toBeGreaterThanOrEqual(30_000);
    });

    it("leaves alone what it cannot read, and one failure does not stop the others", async () => {
      deadLetters.listUnsettled.mockResolvedValue([
        makeDeadLetter({ queue: "unknown", key: "unknown" }),
        makeDeadLetter({ data: 1, key: "invalid" }),
        makeDeadLetter({ key: "broken" }),
        makeDeadLetter({ key: "good" }),
      ]);
      source.stateOf
        .mockRejectedValueOnce(new Error("db down"))
        .mockResolvedValue("done");
      await sut.execute();
      expect(ended()).toEqual({ resolved: ["good"], discarded: [] });
    });

    it("checks a page in each run, and starts over after the last one", async () => {
      const page = (size: number) =>
        Array.from({ length: size }, () => makeDeadLetter());
      const [first, second] = [page(100), page(3)];
      deadLetters.listUnsettled
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second);
      for (let run = 0; run < 3; run++) await sut.execute();
      expect(
        deadLetters.listUnsettled.mock.calls.map(([, afterId]) => afterId),
      ).toEqual(["", first[99]!.id, ""]);
    });
  });

  it("one queue or one step that fails does not stop the others", async () => {
    const other = defineQueue({ name: "other" });
    const otherSource = mockSource();
    otherSource.claimPending.mockResolvedValue([
      { data: { id: "a" }, since: null },
    ]);
    queues.registrations.mockReturnValue([
      { queue, source },
      { queue: other, source: otherSource },
    ]);
    queues.listFailed.mockImplementation(
      async ({ name }: QueueDefinition<Data>) => {
        if (name === "spec") throw new Error("Redis did not answer");
        return [];
      },
    );
    source.claimPending.mockRejectedValue(new Error("db down"));
    deadLetters.listRedriveRequests.mockRejectedValue(new Error("db down"));

    await expect(sut.execute()).resolves.toBeUndefined();

    expect(source.claimPending).toHaveBeenCalled();
    expect(queues.addMissing).toHaveBeenCalledWith(other, { id: "a" });
    expect(deadLetters.listUnsettled).toHaveBeenCalled();
    expect(
      logger.error.mock.calls.map(([fields]) => fields as object),
    ).toMatchObject([
      { step: "reconcile", queue: "spec" },
      { step: "sweep", queue: "spec" },
      { step: "redrive", queue: null },
    ]);
    // An error can quote what somebody wrote.
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("db down");
  });

  it("reconciles a queue before it sweeps it", async () => {
    await sut.execute();
    expect(queues.listFailed.mock.invocationCallOrder[0]).toBeLessThan(
      source.claimPending.mock.invocationCallOrder[0]!,
    );
  });
});
