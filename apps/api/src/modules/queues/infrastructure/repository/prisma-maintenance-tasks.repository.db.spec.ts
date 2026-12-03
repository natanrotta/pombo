import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase } from "@test/database";
import { PrismaMaintenanceTasksRepository } from "./prisma-maintenance-tasks.repository";

describe.skipIf(noTestDatabase)("PrismaMaintenanceTasksRepository", () => {
  const sut = new PrismaMaintenanceTasksRepository();
  // Names of this run only, so other specs and the real tasks are untouched.
  let names: string[];
  const at = (iso: string) => new Date(iso);

  beforeEach(() => {
    names = [`a-${randomUUID()}`, `b-${randomUUID()}`];
  });
  afterEach(() =>
    prisma.maintenance_task.deleteMany({ where: { name: { in: names } } }),
  );

  it("a new task is due at once, and only once a day", async () => {
    const first = await sut.claimDue(
      names,
      "2026-12-03",
      at("2026-12-03T06:00:00Z"),
      10,
    );
    expect(first.sort()).toEqual([...names].sort());
    expect(
      await sut.claimDue(names, "2026-12-03", at("2026-12-03T07:00:00Z"), 10),
    ).toEqual([]);
    expect(
      (
        await sut.claimDue(names, "2026-12-04", at("2026-12-04T06:00:00Z"), 10)
      ).sort(),
    ).toEqual([...names].sort());
  });

  it("two processes never claim the same task", async () => {
    const [one, two] = await Promise.all([
      sut.claimDue(names, "2026-12-03", new Date(), 10),
      sut.claimDue(names, "2026-12-03", new Date(), 10),
    ]);
    expect([...one, ...two].sort()).toEqual([...names].sort());
  });

  it("claims no more than the limit, and ignores names it was not given", async () => {
    await sut.claimDue(names, "2026-12-02", new Date(), 10);
    expect(
      await sut.claimDue([names[0]!], "2026-12-03", new Date(), 10),
    ).toEqual([names[0]]);
    expect(await sut.claimDue(names, "2026-12-04", new Date(), 1)).toHaveLength(
      1,
    );
  });

  it("is done once the claimed run finished, and runs again when reopened", async () => {
    const [name] = names as [string];
    expect(await sut.stateOf(name)).toBe("gone");
    await sut.claimDue([name], "2026-12-03", at("2026-12-03T06:00:00Z"), 10);
    expect(await sut.stateOf(name)).toBe("pending");
    await sut.finish(name, 42, at("2026-12-03T06:01:00Z"));
    expect(await sut.stateOf(name)).toBe("done");
    expect(
      await prisma.maintenance_task.findUniqueOrThrow({ where: { name } }),
    ).toMatchObject({ deleted: 42 });

    expect(await sut.reopen(name)).toBe(true);
    expect(
      await sut.claimDue([name], "2026-12-03", at("2026-12-03T09:00:00Z"), 10),
    ).toEqual([name]);
    expect(await sut.stateOf(name)).toBe("pending");
    expect(await sut.reopen(`missing-${randomUUID()}`)).toBe(false);
  });
});
