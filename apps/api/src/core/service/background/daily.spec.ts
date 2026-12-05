import type { InjectionToken } from "tsyringe";
import type { Mock } from "vitest";
import { DI_TOKENS } from "@core/container/tokens";
import { ExpireInstagramTokensUseCase } from "@modules/instagram/application/use-case/devices";
import { ExpireOfficialTokensUseCase } from "@modules/whatsapp-official/application/use-case/devices";
import { dailyTasks, msUntilDaily, runDailyTasks, startDaily } from "./daily";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));
const lock = vi.hoisted(() => ({ locked: true }));
vi.mock("@core/database/prisma/prisma-client", () => ({
  prisma: {
    $transaction: vi.fn(
      async (work: (tx: unknown) => Promise<unknown>, _options: unknown) =>
        work({ $queryRaw: async () => [{ locked: lock.locked }] }),
    ),
  },
}));

const DAY_MS = 24 * 60 * 60 * 1000;

/** A repository whose every method deletes `deleted` rows. */
const fakeRepository = (deleted = 2) => {
  const methods: Record<string, Mock> = {};
  return new Proxy(methods, {
    get: (target, key: string) =>
      (target[key] ??= vi.fn().mockResolvedValue(deleted)),
  });
};

describe("msUntilDaily", () => {
  it.each([
    ["2026-12-03T05:59:00Z", 60_000], // 02:59 in São Paulo
    ["2026-12-03T06:00:00Z", DAY_MS], // 03:00: the next one
    ["2026-12-03T07:00:00Z", DAY_MS - 3_600_000],
  ])("at %s it waits %d ms", (now, ms) => {
    expect(msUntilDaily(new Date(now))).toBe(ms);
  });
});

describe("dailyTasks", () => {
  const now = new Date("2026-12-03T06:00:00Z");
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const repositories = new Map<unknown, ReturnType<typeof fakeRepository>>();
  const resolve = <T>(token: InjectionToken<T>): T => {
    if (!repositories.has(token)) repositories.set(token, fakeRepository());
    return repositories.get(token) as T;
  };
  const called = (token: unknown, method: string) =>
    (repositories.get(token) as unknown as Record<string, Mock>)[method]!.mock
      .calls[0];
  const names = Object.keys(dailyTasks(resolve, now));

  beforeEach(async () => {
    repositories.clear();
    for (const task of Object.values(dailyTasks(resolve, now))) {
      await task();
    }
  });

  it("never deletes a message, a chat, a comment or a send", () => {
    for (const name of ["messages", "instagramInteractions", "outbox"]) {
      expect(names).not.toContain(name);
    }
    for (const token of [
      DI_TOKENS.InstagramInteractionsRepository,
      DI_TOKENS.OutboxRepository,
      DI_TOKENS.InstagramSendsRepository,
    ]) {
      expect(repositories.has(token)).toBe(false);
    }
  });

  it("keeps finished work for a week", () => {
    for (const token of [
      DI_TOKENS.DeviceEventsRepository,
      DI_TOKENS.WebhookDeliveriesRepository,
    ]) {
      expect(called(token, "purge")).toEqual([daysAgo(7)]);
    }
  });

  it("empties the payloads of a month ago", () => {
    expect(
      called(DI_TOKENS.ConversationsRepository, "clearRawInternal"),
    ).toEqual([daysAgo(30)]);
  });

  it("deletes no file: the media loop and the storage's own rule do", () => {
    expect(repositories.has(DI_TOKENS.MessageMediaRepository)).toBe(false);
    expect(repositories.has(DI_TOKENS.StorageProvider)).toBe(false);
  });

  it("marks the devices whose token of Meta ended, as of this night", () => {
    expect(called(ExpireOfficialTokensUseCase, "execute")).toEqual([now]);
    expect(called(ExpireInstagramTokensUseCase, "execute")).toEqual([now]);
  });

  it("deletes the codes and links that expired a day ago", () => {
    expect(
      called(DI_TOKENS.EmailVerificationPinRepository, "purgeExpired"),
    ).toEqual([daysAgo(1)]);
    expect(
      called(DI_TOKENS.PasswordResetTokenRepository, "purgeExpired"),
    ).toEqual([daysAgo(1)]);
  });
});

describe("runDailyTasks", () => {
  const now = new Date("2026-12-03T06:00:00Z");
  const logger = { info: vi.fn(), error: vi.fn() };
  const tokens = [
    DI_TOKENS.DeviceEventsRepository,
    DI_TOKENS.WebhookDeliveriesRepository,
    DI_TOKENS.EmailVerificationPinRepository,
    DI_TOKENS.PasswordResetTokenRepository,
    DI_TOKENS.ConversationsRepository,
    ExpireOfficialTokensUseCase,
    ExpireInstagramTokensUseCase,
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    lock.locked = true;
    registry.clear();
    for (const token of tokens) registry.set(token, fakeRepository(0));
  });

  it("runs every task, and a failure does not stop the others", async () => {
    const events = fakeRepository();
    events["purge"]!.mockRejectedValue(new TypeError("db"));
    registry.set(DI_TOKENS.DeviceEventsRepository, events);
    registry.set(DI_TOKENS.WebhookDeliveriesRepository, fakeRepository(3));
    await expect(runDailyTasks(logger, now)).resolves.toBe(true);
    expect(logger.error).toHaveBeenCalledWith(
      { task: "events", error: "TypeError" },
      expect.any(String),
    );
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      { task: "deliveries", count: 3 },
      expect.any(String),
    );
    const expire = registry.get(ExpireInstagramTokensUseCase) as Record<
      string,
      Mock
    >;
    expect(expire["execute"]).toHaveBeenCalledWith(now);
  });

  it("does nothing while another process has them", async () => {
    lock.locked = false;
    await expect(runDailyTasks(logger, now)).resolves.toBe(false);
    const events = registry.get(DI_TOKENS.DeviceEventsRepository) as Record<
      string,
      Mock
    >;
    expect(events["purge"]).not.toHaveBeenCalled();
  });
});

describe("startDaily", () => {
  const logger = { info: vi.fn(), error: vi.fn() };
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: new Date("2026-12-03T05:00:00Z") });
  });
  afterEach(() => vi.useRealTimers());

  it("runs at 03:00 in São Paulo, every day", async () => {
    const run = vi.fn(async () => true);
    const stop = startDaily(logger, run);
    await vi.advanceTimersByTimeAsync(60 * 60_000 - 1);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(DAY_MS);
    expect(run).toHaveBeenCalledTimes(2);
    await stop();
  });

  it("a run that fails is logged, and the next day runs again", async () => {
    const run = vi.fn(async () => true);
    run.mockRejectedValueOnce(new RangeError("lock"));
    const stop = startDaily(logger, run);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(logger.error).toHaveBeenCalledWith(
      { job: "daily", error: "RangeError" },
      expect.any(String),
    );
    await vi.advanceTimersByTimeAsync(DAY_MS);
    expect(run).toHaveBeenCalledTimes(2);
    await stop();
  });

  it("stops, waiting for the run in progress", async () => {
    let end!: () => void;
    const run = vi.fn(
      () => new Promise<boolean>((done) => (end = () => done(true))),
    );
    const stop = startDaily(logger, run);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    let stopped = false;
    const stopping = stop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);
    end();
    await stopping;
    await vi.advanceTimersByTimeAsync(2 * DAY_MS);
    expect(run).toHaveBeenCalledOnce();
  });
});
