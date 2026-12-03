import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase, seedDevice, type SeededDevice } from "@test/database";
import { PrismaApiUsageRepository } from "./prisma-api-usage.repository";

const at = (iso: string) => new Date(iso);

describe.skipIf(noTestDatabase)("PrismaApiUsageRepository (Postgres)", () => {
  const sut = new PrismaApiUsageRepository();
  let mine: SeededDevice;
  let theirs: SeededDevice;

  beforeEach(async () => {
    [mine, theirs] = await Promise.all([seedDevice(), seedDevice()]);
  });
  afterEach(() => Promise.all([mine.remove(), theirs.remove()]));

  it("adds concurrent flushes of an hour without losing one", async () => {
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        sut.addInternal(mine.accountId, at(`2026-12-03T10:${10 + i}:00Z`), 3),
      ),
    );
    await sut.addInternal(mine.accountId, at("2026-12-03T11:00:00Z"), 1);

    expect(
      await sut.hourly(mine.accountId, at("2026-12-03T10:30:00Z")),
    ).toEqual([
      { hour: at("2026-12-03T10:00:00Z"), count: 60 },
      { hour: at("2026-12-03T11:00:00Z"), count: 1 },
    ]);
  });

  it("skips an account that no longer exists", async () => {
    await expect(
      sut.addInternal(
        "00000000-0000-4000-8000-000000000000",
        at("2026-12-03T10:00:00Z"),
        5,
      ),
    ).resolves.toBeUndefined();
  });

  it("never shows another account's requests", async () => {
    await sut.addInternal(theirs.accountId, at("2026-12-03T10:00:00Z"), 1);
    expect(
      await sut.hourly(mine.accountId, at("2026-12-03T00:00:00Z")),
    ).toEqual([]);
  });

  it("purges the hours before the cut, of every account", async () => {
    await sut.addInternal(mine.accountId, at("2026-11-30T23:59:00Z"), 1);
    await sut.addInternal(theirs.accountId, at("2026-11-30T08:00:00Z"), 1);
    await sut.addInternal(mine.accountId, at("2026-12-01T00:00:00Z"), 1);

    expect(await sut.purgeInternal(at("2026-12-01T00:00:00Z"))).toBe(2);
    expect(
      await prisma.api_request_count.count({
        where: { account_id: { in: [mine.accountId, theirs.accountId] } },
      }),
    ).toBe(1);
  });
});
