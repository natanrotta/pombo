import { randomUUID } from "node:crypto";
import { prisma } from "@core/database/prisma/prisma-client";
import type { ProblemKind } from "@modules/alerts/domain/value-object/problem";
import { noTestDatabase, seedDevice } from "@test/database";
import { PrismaAlertsRepository } from "./prisma-alerts.repository";

describe.skipIf(noTestDatabase)("PrismaAlertsRepository (Postgres)", () => {
  const sut = new PrismaAlertsRepository();
  const START = Date.parse("2026-01-01T12:00:00Z");
  const minute = (n: number) => new Date(START + n * 60_000);
  let device: Awaited<ReturnType<typeof seedDevice>>;
  let key: string;

  const open = (
    kind: ProblemKind,
    at: number,
    { urgent = true, notifyAt = at } = {},
  ) =>
    sut.open(
      {
        key,
        deviceId: device.deviceId,
        kind,
        urgent,
        notifyAt: minute(notifyAt),
      },
      minute(at),
    );
  const claim = async (at: number) =>
    (
      await sut.claimDue(minute(at), minute(at + 2), {
        kinds: ["dead_letters"],
        toldBefore: minute(at - 60),
      })
    ).filter((alert) => alert.key === key);
  const tell = async (at: number) => {
    const due = await claim(at);
    for (const alert of due) await sut.markTold(alert, minute(at));
    return due.map(({ kind, resolvedAt }) => (resolvedAt ? "end" : kind));
  };

  beforeEach(async () => {
    device = await seedDevice();
    key = `test:${randomUUID()}`;
  });
  afterEach(() => device.remove());

  it("reminds of some kinds, and only of them", async () => {
    await open("dead_letters", 0);
    expect(await tell(0)).toEqual(["dead_letters"]);
    expect(await tell(59)).toEqual([]);
    expect(await tell(61)).toEqual(["dead_letters"]);
    expect(await tell(100)).toEqual([]);
    expect(await tell(122)).toEqual(["dead_letters"]);
  });

  it("tells a problem once, after its wait", async () => {
    await open("disconnected", 0, { urgent: false, notifyAt: 5 });
    expect(await tell(4)).toEqual([]);
    await open("disconnected", 4, { urgent: false, notifyAt: 9 });
    expect(await tell(5)).toEqual(["disconnected"]);
    await open("disconnected", 6, { urgent: false, notifyAt: 11 });
    expect(await tell(60)).toEqual([]);
  });

  it("says nothing about a problem that ended before it was told", async () => {
    await open("disconnected", 0, { urgent: false, notifyAt: 5 });
    await sut.resolve(key, minute(1));
    expect(await tell(10)).toEqual([]);
  });

  it("tells the end once, and then the problem can be told again", async () => {
    await open("banned", 0);
    await tell(0);
    await sut.resolve(key, minute(1));
    await sut.resolve(key, minute(2));
    expect(await tell(3)).toEqual(["end"]);
    expect(await tell(9)).toEqual([]);

    await open("banned", 10);
    expect(await tell(10)).toEqual(["banned"]);
  });

  it("an urgent problem replaces another, and a drop never does", async () => {
    await open("disconnected", 0, { urgent: false });
    await tell(0);
    await open("temp_banned", 1);
    expect(await tell(1)).toEqual(["temp_banned"]);
    await open("disconnected", 2, { urgent: false });
    expect(await tell(2)).toEqual([]);
    await open("banned", 3);
    expect(await tell(3)).toEqual(["banned"]);
  });

  it("the end is told even if it became something else in between", async () => {
    await open("disconnected", 0, { urgent: false });
    await tell(0);
    await open("unstable", 1);
    await sut.resolve(key, minute(1));
    const [end] = await claim(1);
    expect(end).toMatchObject({
      kind: "disconnected",
      resolvedAt: minute(1),
    });
  });

  it("a failed e-mail, or a crash, is tried again after the lease", async () => {
    await open("banned", 0);
    expect(await claim(0)).toHaveLength(1);
    expect(await claim(1)).toEqual([]);
    expect(await tell(2)).toEqual(["banned"]);
  });

  it("two processes never take the same e-mail", async () => {
    await open("banned", 0);
    const [a, b] = await Promise.all([claim(0), claim(0)]);
    expect(a.length + b.length).toBe(1);
  });

  it("a problem back before its end was told says nothing", async () => {
    await open("banned", 0);
    await tell(0);
    await sut.resolve(key, minute(1));
    await open("banned", 2);
    expect(await tell(9)).toEqual([]);
  });

  it("a problem back while its end is being told is news again", async () => {
    await open("banned", 0);
    await tell(0);
    await sut.resolve(key, minute(1));
    const [end] = await claim(1);
    await open("banned", 1);
    await sut.markTold(end!, minute(1));
    expect(await tell(2)).toEqual(["banned"]);
  });

  it("an urgent kind that arrives during a send is still told", async () => {
    await open("disconnected", 0, { urgent: false });
    const [first] = await claim(0);
    await open("banned", 0);
    await sut.markTold(first!, minute(0));
    expect(await tell(1)).toEqual(["banned"]);
  });

  it("is forgotten when discarded, and with its device", async () => {
    await open("banned", 0);
    await sut.discard([key]);
    expect(await tell(0)).toEqual([]);

    await open("banned", 0);
    await device.remove();
    expect(await prisma.alert.count({ where: { key } })).toBe(0);
    device = await seedDevice(); // for afterEach
  });
});
