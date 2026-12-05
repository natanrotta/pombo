import { randomUUID } from "node:crypto";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { prisma } from "@core/database/prisma/prisma-client";
import { noTestDatabase, seedDevice, type SeededDevice } from "@test/database";
import { mockLoggerProvider } from "@test/mocks";
import { PgDeviceEventsListener } from "./pg-device-events.listener";

// Other specs listen too, so the connections of this one have a name.
const { application } = vi.hoisted(() => ({
  application: `spec-${Math.random().toString(36).slice(2)}`,
}));
vi.mock("@core/config", async (importOriginal) => {
  const real = await importOriginal<typeof import("@core/config")>();
  const url = new URL(real.env.DATABASE_URL);
  url.searchParams.set("application_name", application);
  return { ...real, env: { ...real.env, DATABASE_URL: url.toString() } };
});

describe.skipIf(noTestDatabase)("PgDeviceEventsListener (Postgres)", () => {
  const logger = mockLoggerProvider();
  let sut: PgDeviceEventsListener;
  let device: SeededDevice;
  let heard: string[];

  const notify = (deviceId: string) =>
    prisma.$executeRaw`SELECT pg_notify('device_events', ${deviceId})`;
  const until = (check: () => Promise<void> | void, timeout = 5000) =>
    vi.waitFor(check, { timeout, interval: 20 });
  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const connections = async (): Promise<number[]> => {
    const rows = await prisma.$queryRaw<{ pid: number }[]>`
      SELECT pid FROM pg_stat_activity
      WHERE application_name = ${application} AND query LIKE 'LISTEN %'`;
    return rows.map(({ pid }) => pid);
  };
  const terminate = (pid: number) =>
    prisma.$queryRaw`SELECT pg_terminate_backend(${pid}::int)`;

  const listen = () =>
    sut.subscribe((id) => {
      if (id === device.deviceId) heard.push(id);
    });
  /** Resolves with the process that serves the connection. */
  const connected = async (timeout?: number): Promise<number> => {
    await until(
      async () => expect(await connections()).toHaveLength(1),
      timeout,
    );
    return (await connections())[0]!;
  };
  /** Notifications arrive in order: after this, so did the earlier ones. */
  const settle = async () => {
    const probe = randomUUID();
    const told = vi.fn();
    const stop = sut.subscribe((id) => id === probe && told());
    await notify(probe);
    await until(() => expect(told).toHaveBeenCalled());
    stop();
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    heard = [];
    device = await seedDevice();
    sut = new PgDeviceEventsListener(logger);
  });
  afterEach(async () => {
    await sut.shutdown();
    await device.remove();
  });

  it("tells about an event only when its transaction commits", async () => {
    const append = (tx: Parameters<typeof appendDeviceEvent>[0]) =>
      appendDeviceEvent(tx, device.deviceId, "device.alert", {
        kind: "phone_inactive",
      });
    listen();
    await connected();
    await prisma.$transaction(async (tx) => {
      await append(tx);
      await settle();
      expect(heard).toEqual([]);
    });
    await until(() => expect(heard).toEqual([device.deviceId]));

    await expect(
      prisma.$transaction(async (tx) => {
        await append(tx);
        throw new Error("rolled back");
      }),
    ).rejects.toThrow("rolled back");
    await settle();
    expect(heard).toHaveLength(1);
  });

  it("opens one connection, with the first listener, for all of them", async () => {
    await sleep(100);
    expect(await connections()).toEqual([]);
    const stop = listen();
    listen();
    await connected();
    await notify(device.deviceId);
    await until(() => expect(heard).toHaveLength(2));

    stop();
    await notify(device.deviceId);
    await settle();
    expect(heard).toHaveLength(3);
    expect(await connections()).toHaveLength(1);
  });

  it("connects again when it loses the connection", async () => {
    listen();
    const lost = await connected();
    await terminate(lost);
    await until(() => expect(logger.warn).toHaveBeenCalledTimes(1));
    await notify(device.deviceId); // missed: the next round of the loop finds it anyway

    expect(await connected(10_000)).not.toBe(lost);
    await notify(device.deviceId);
    await until(() => expect(heard).toEqual([device.deviceId]));
    // One loss, one warning, whatever the number of errors.
    expect(logger.warn).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("closes the connection on a shutdown, and does not open another one", async () => {
    listen();
    await connected();
    await sut.shutdown();
    await until(async () => expect(await connections()).toEqual([]));

    await notify(device.deviceId);
    await sleep(2500);
    expect(await connections()).toEqual([]);
    expect(heard).toEqual([]);
    expect(logger.warn).not.toHaveBeenCalled();
  }, 10_000);

  it("a shutdown also cancels a reconnection", async () => {
    listen();
    await terminate(await connected());
    await until(() => expect(logger.warn).toHaveBeenCalledTimes(1));
    await sut.shutdown();
    await sleep(2500);
    expect(await connections()).toEqual([]);
  }, 10_000);

  it("a shutdown while it connects leaves nothing open", async () => {
    listen();
    await sut.shutdown();
    await sleep(500);
    expect(await connections()).toEqual([]);
  });

  it("a shutdown with no listener does nothing", async () => {
    await expect(sut.shutdown()).resolves.toBeUndefined();
  });
});
