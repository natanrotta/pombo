import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { recordDeadLetter } from "@core/database/record-dead-letter";
import type { DeadLetter } from "@modules/queues/domain/entity/dead-letter.entity";
import type { QueueFailure } from "@shared/provider/queue-provider.interface";
import { noTestDatabase } from "@test/database";
import { PrismaDeadLettersRepository } from "./prisma-dead-letters.repository";

describe.skipIf(noTestDatabase)(
  "PrismaDeadLettersRepository (Postgres)",
  () => {
    const sut = new PrismaDeadLettersRepository();
    /** The table has no owner, so each test has a queue of its own. */
    let queue: string;

    const at = (second: number) =>
      new Date(Date.UTC(2026, 0, 1, 12, 0, second, 123));
    const failure = (
      second: number,
      overrides: Partial<QueueFailure> = {},
    ): QueueFailure => ({
      queue,
      jobId: "job-1",
      key: "key-1",
      data: { id: "1", text: 'it\'s "quoted"' },
      work: null,
      errorKind: "Error",
      errorMessage: `failure ${second}`,
      attempts: 3,
      failedAt: at(second),
      ...overrides,
    });
    const record = (second: number, overrides?: Partial<QueueFailure>) =>
      recordDeadLetter(prisma, failure(second, overrides));
    const rows = () => prisma.queue_dead_letter.findMany({ where: { queue } });
    const row = async () => (await rows())[0]!;
    const only = async (): Promise<DeadLetter> =>
      (await sut.list({ queue }, 10))[0]!;
    const redrive = async (second: number) => {
      expect(await sut.requestRedrive({ queue })).toBe(1);
      await sut.markRedriven((await row()).id, at(second));
    };

    beforeEach(() => {
      queue = `spec-${randomUUID()}`;
    });
    afterEach(() =>
      prisma.queue_dead_letter.deleteMany({
        where: { queue: { startsWith: queue } },
      }),
    );

    describe("recording", () => {
      it("saves a failure as it is", async () => {
        expect(await record(1)).toBe(true);
        expect((await only()).toJSON()).toEqual({
          id: expect.any(String) as string,
          queue,
          key: "key-1",
          data: failure(1).data,
          errorKind: "Error",
          errorMessage: "failure 1",
          attempts: 3,
          status: "OPEN",
          redriveCount: 0,
          firstFailedAt: at(1),
          lastFailedAt: at(1),
          redrivenAt: null,
        });
      });

      it("the same failure twice is one row, and only the first one is new", async () => {
        const results = await Promise.all(
          Array.from({ length: 5 }, () => record(1)),
        );
        expect(results.filter(Boolean)).toHaveLength(1);
        expect(await rows()).toHaveLength(1);
        expect(await record(1)).toBe(false);
      });

      it("other work, or the same key in another queue, has its own row", async () => {
        await record(1);
        expect(await record(1, { key: "key-2" })).toBe(true);
        expect(await record(1, { queue: `${queue}-2` })).toBe(true);
        expect(await rows()).toHaveLength(2);
      });

      it("an old failure never opens again what was redriven after it", async () => {
        await record(2);
        await redrive(5);
        for (const second of [1, 2]) expect(await record(second)).toBe(false);
        expect(await row()).toMatchObject({
          status: "REDRIVEN",
          error_message: "failure 2",
          last_failed_at: at(2),
        });
      });

      it("nor while the redrive is only requested", async () => {
        await record(2);
        await sut.requestRedrive({ queue });
        expect(await record(2)).toBe(false);
        expect((await row()).status).toBe("REDRIVE_REQUESTED");
      });

      it("a newer failure opens the same row, whatever its status", async () => {
        await record(1);
        await redrive(2);
        expect(
          await record(3, {
            errorKind: "Other",
            attempts: 5,
            data: { id: "x" },
          }),
        ).toBe(true);
        expect(await row()).toMatchObject({
          status: "OPEN",
          error_kind: "Other",
          error_message: "failure 3",
          attempts: 5,
          redrive_count: 1,
          first_failed_at: at(1),
          last_failed_at: at(3),
        });

        await sut.resolve(await only(), at(4));
        expect(await record(5)).toBe(true);
        await sut.discard(await only(), "why", at(6));
        expect(await record(7)).toBe(true);
        expect(await row()).toMatchObject({
          status: "OPEN",
          resolved_at: null,
          resolution_note: null,
        });
        expect(await rows()).toHaveLength(1);
      });

      it("belongs to the transaction of whoever calls it", async () => {
        await expect(
          prisma.$transaction(async (tx) => {
            expect(await recordDeadLetter(tx, failure(1))).toBe(true);
            throw new Error("the row could not be marked");
          }),
        ).rejects.toThrow("could not be marked");
        expect(await rows()).toEqual([]);
        // So it is still new.
        expect(await record(1)).toBe(true);
      });

      it("works for work that has no row", async () => {
        await sut.record(failure(1));
        await sut.record(failure(1));
        expect(await rows()).toHaveLength(1);
      });
    });

    it("finds what is not over, the oldest failure first", async () => {
      await record(3, { key: "c", errorKind: "Timeout" });
      await record(1, { key: "a" });
      await record(2, { key: "b", errorKind: "Timeout" });
      const keys = async (filter: Parameters<typeof sut.list>[0], limit = 10) =>
        (await sut.list({ queue, ...filter }, limit)).map(({ key }) => key);

      expect(await keys({})).toEqual(["a", "b", "c"]);
      expect(await keys({}, 2)).toEqual(["a", "b"]);
      expect(await keys({ errorKind: "Timeout" })).toEqual(["b", "c"]);
      const [first] = await sut.list({ queue }, 1);
      expect(await keys({ id: first!.id })).toEqual(["a"]);
      expect(await keys({ id: first!.id, errorKind: "Timeout" })).toEqual([]);

      await sut.resolve(first!, at(9));
      expect(await sut.requestRedrive({ queue, errorKind: "Timeout" })).toBe(2);
      expect(await keys({})).toEqual(["b", "c"]);
    });

    it("counts, by queue, only what waits for a person", async () => {
      for (const key of ["a", "b", "c", "d"]) await record(1, { key });
      await record(1, { queue: `${queue}-2` });
      const [a, b, c] = await sut.list({ queue }, 10);
      await sut.resolve(a!, at(2));
      await sut.discard(b!, "why", at(2));
      await sut.requestRedrive({ id: c!.id });
      const open = await sut.countOpen();
      expect([open[queue], open[`${queue}-2`]]).toEqual([1, 1]);

      await sut.resolve(
        (await sut.list({ queue: `${queue}-2` }, 1))[0]!,
        at(2),
      );
      expect(await sut.countOpen()).not.toHaveProperty(`${queue}-2`);
    });

    describe("redriving", () => {
      const requested = async () =>
        (await sut.listRedriveRequests([queue], 1000)).map(({ key }) => key);

      it("is requested only for what is open", async () => {
        await record(1);
        expect(await sut.requestRedrive({ queue })).toBe(1);
        expect(await sut.requestRedrive({ queue })).toBe(0);
        expect(await requested()).toEqual(["key-1"]);
        expect(await sut.listRedriveRequests(["another"], 1000)).toEqual([]);

        await sut.markRedriven((await row()).id, at(2));
        expect(await requested()).toEqual([]);
        expect(await sut.requestRedrive({ queue })).toBe(0);
        expect(await row()).toMatchObject({
          status: "REDRIVEN",
          redriven_at: at(2),
          redrive_count: 1,
        });
      });

      it("a failure that came first wins", async () => {
        await record(1);
        await sut.requestRedrive({ queue });
        // The new job fails before the worker that added it says so.
        await record(2);
        await sut.markRedriven((await row()).id, at(3));
        expect(await row()).toMatchObject({ status: "OPEN", redrive_count: 0 });
      });
    });

    describe("ending", () => {
      it("the end of one that failed again meanwhile is ignored", async () => {
        await record(1);
        const seen = await only();
        await record(2);
        await sut.resolve(seen, at(3));
        await sut.discard(seen, "why", at(3));
        expect((await row()).status).toBe("OPEN");

        await sut.resolve(await only(), at(3));
        expect(await row()).toMatchObject({
          status: "RESOLVED",
          resolved_at: at(3),
          resolution_note: null,
        });
      });

      it("what is over stays as it ended", async () => {
        await record(1);
        const letter = await only();
        await sut.discard(letter, "why", at(2));
        await sut.resolve(letter, at(3));
        expect(await row()).toMatchObject({
          status: "DISCARDED",
          resolved_at: at(2),
          resolution_note: "why",
        });
        expect(await sut.list({ id: letter.id }, 1)).toEqual([]);
      });

      it("the database refuses to discard one without a reason", async () => {
        await record(1);
        await expect(
          prisma.queue_dead_letter.updateMany({
            where: { queue },
            data: { status: "DISCARDED" },
          }),
        ).rejects.toThrow();
        expect((await row()).status).toBe("OPEN");
      });
    });

    it("pages, by id, through what can be settled", async () => {
      for (const [key, second] of [
        ["open", 1],
        ["recent failure", 50],
        ["redriven", 1],
        ["redriven just now", 1],
        ["requested", 1],
        ["resolved", 1],
      ] as const) {
        await record(second, { key });
      }
      const idOf = async (key: string) =>
        (await rows()).find((each) => each.job_id === key)!.id;
      for (const [key, second] of [
        ["redriven", 5],
        ["redriven just now", 50],
      ] as const) {
        const id = await idOf(key);
        await sut.requestRedrive({ id });
        await sut.markRedriven(id, at(second));
      }
      await sut.requestRedrive({ id: await idOf("requested") });
      const letters = await sut.list({ queue }, 10);
      await sut.resolve(
        letters.find(({ key }) => key === "resolved")!,
        at(2),
      );

      const keys: string[] = [];
      let afterId = "";
      for (;;) {
        const page = await sut.listUnsettled(at(30), afterId, 1);
        if (page.length === 0) break;
        // Another test can have its own.
        keys.push(...page.filter((l) => l.queue === queue).map((l) => l.key));
        expect(page[0]!.id > afterId).toBe(true);
        afterId = page[0]!.id;
      }
      expect(keys.sort()).toEqual(["open", "redriven"]);
    });

    it("purges only what has been over for long", async () => {
      const long = new Date("2000-01-01");
      for (const key of ["open", "resolved", "discarded", "recent"]) {
        await record(1, { key, failedAt: long });
      }
      for (const letter of await sut.list({ queue }, 10)) {
        if (letter.key === "resolved") await sut.resolve(letter, long);
        if (letter.key === "discarded") await sut.discard(letter, "why", long);
        if (letter.key === "recent") await sut.resolve(letter, at(1));
      }
      expect(await sut.purge(new Date("2000-01-02"))).toBeGreaterThanOrEqual(2);
      expect((await rows()).map(({ job_id }) => job_id).sort()).toEqual([
        "open",
        "recent",
      ]);
    });
  },
);
