import type { InjectionToken } from "tsyringe";
import type { Mock } from "vitest";
import { DI_TOKENS } from "@core/container/tokens";
import { PurgeStoredFilesUseCase } from "@modules/conversations/application/use-case/media";
import { mockDeadLettersRepository } from "@modules/queues/test/mock-dead-letters.repository";
import { RenewInstagramTokensUseCase } from "@modules/instagram/application/use-case/devices";
import { RenewOfficialTokensUseCase } from "@modules/whatsapp-official/application/use-case/devices";
import type { IMaintenanceTasksRepository } from "@modules/queues/domain/repository/maintenance-tasks-repository.interface";
import type {
  QueueFailure,
  QueueHandler,
  WorkSource,
} from "@shared/provider/queue-provider.interface";
import { mockQueueProvider } from "@test/mocks";
import {
  MAINTENANCE_QUEUE,
  MAINTENANCE_TASK_NAMES,
  type MaintenanceWork,
  maintenanceDay,
  maintenanceTasks,
  registerMaintenanceQueue,
} from "./maintenance";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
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

describe("maintenanceDay", () => {
  it.each([
    ["2026-12-03T05:59:59Z", "2026-12-02"], // 02:59 in São Paulo
    ["2026-12-03T06:00:00Z", "2026-12-03"], // 03:00
    ["2026-12-04T02:59:00Z", "2026-12-03"], // 23:59
  ])("at %s it is %s", (now, day) => {
    expect(maintenanceDay(new Date(now))).toBe(day);
  });
});

describe("maintenanceTasks", () => {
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

  beforeEach(async () => {
    repositories.clear();
    for (const task of Object.values(maintenanceTasks(resolve, now))) {
      await task();
    }
  });

  it("never deletes a message, a chat or a comment", () => {
    expect(MAINTENANCE_TASK_NAMES).not.toContain("messages");
    expect(MAINTENANCE_TASK_NAMES).not.toContain("instagramInteractions");
    expect(repositories.has(DI_TOKENS.InstagramInteractionsRepository)).toBe(
      false,
    );
  });

  it("keeps finished work for a week", () => {
    for (const token of [
      DI_TOKENS.DeviceEventsRepository,
      DI_TOKENS.WebhookDeliveriesRepository,
      DI_TOKENS.OutboxRepository,
      DI_TOKENS.InstagramOutboxRepository,
    ]) {
      expect(called(token, "purge")).toEqual([daysAgo(7)]);
    }
    expect(called(DI_TOKENS.OfficialOutboxRepository, "purge")).toEqual([
      daysAgo(7),
    ]);
  });

  it("keeps webhooks while Meta may send them again, and failures a month", () => {
    expect(called(DI_TOKENS.OfficialInboxRepository, "purgeEvents")).toEqual([
      daysAgo(8),
      daysAgo(30),
    ]);
    expect(called(DI_TOKENS.InstagramInboxRepository, "purgeEvents")).toEqual([
      daysAgo(2),
      daysAgo(30),
    ]);
    expect(called(DI_TOKENS.DeadLettersRepository, "purge")).toEqual([
      daysAgo(30),
    ]);
    expect(called(DI_TOKENS.DevicesRepository, "purgeConnectionLog")).toEqual([
      daysAgo(90),
    ]);
  });

  it("empties the payloads of a month ago, and deletes the files let go", () => {
    expect(
      called(DI_TOKENS.ConversationsRepository, "clearRawInternal"),
    ).toEqual([daysAgo(30)]);
    expect(repositories.get(PurgeStoredFilesUseCase)).toBeDefined();
  });

  it("deletes the uploads three days old, once every send had its time", () => {
    expect(called(DI_TOKENS.MediaUploadsRepository, "purgeInternal")).toEqual([
      daysAgo(3),
    ]);
  });

  it("keeps the API request counts two days, a day past what the screen shows", () => {
    expect(called(DI_TOKENS.ApiUsageRepository, "purgeInternal")).toEqual([
      daysAgo(2),
    ]);
  });

  it("renews the tokens of Meta that are about to expire, as of this night", () => {
    expect(called(RenewOfficialTokensUseCase, "execute")).toEqual([now]);
    expect(called(RenewInstagramTokensUseCase, "execute")).toEqual([now]);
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

describe("the maintenance queue", () => {
  const now = new Date("2026-12-03T06:30:00Z");
  let queues: ReturnType<typeof mockQueueProvider>;
  let deadLetters: ReturnType<typeof mockDeadLettersRepository>;
  let tasks: { [K in keyof IMaintenanceTasksRepository]: Mock };
  let events: ReturnType<typeof fakeRepository>;

  const registered = () => {
    const call = queues.register.mock.calls.find(
      ([queue]) => (queue as { name: string }).name === MAINTENANCE_QUEUE.name,
    ) as unknown as [
      unknown,
      QueueHandler<MaintenanceWork>,
      WorkSource<MaintenanceWork>,
    ];
    return {
      run: (data: MaintenanceWork) => call[1]({ data }),
      source: call[2],
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now });
    queues = mockQueueProvider();
    deadLetters = mockDeadLettersRepository();
    tasks = {
      claimDue: vi.fn().mockResolvedValue(["events"]),
      finish: vi.fn().mockResolvedValue(undefined),
      reopen: vi.fn().mockResolvedValue(true),
      stateOf: vi.fn().mockResolvedValue("done"),
    };
    events = fakeRepository(5);
    registry
      .set(DI_TOKENS.MaintenanceTasksRepository, tasks)
      .set(DI_TOKENS.DeadLettersRepository, deadLetters)
      .set(DI_TOKENS.DeviceEventsRepository, events);
    registerMaintenanceQueue(queues);
  });
  afterEach(() => vi.useRealTimers());

  it("claims the tasks of the day that is due", async () => {
    expect(await registered().source.claimPending(now, 10)).toEqual([
      { data: { name: "events" }, since: null },
    ]);
    expect(tasks.claimDue).toHaveBeenCalledWith(
      MAINTENANCE_TASK_NAMES,
      "2026-12-03",
      now,
      10,
    );
  });

  it("runs a task and saves how many rows went", async () => {
    await registered().run({ name: "events" });
    expect(
      (events as unknown as Record<string, Mock>)["purge"],
    ).toHaveBeenCalledTimes(1);
    expect(tasks.finish).toHaveBeenCalledWith("events", 5, now);
  });

  it("a task that fails is not finished, so the queue retries it", async () => {
    (events as unknown as Record<string, Mock>)["purge"] = vi
      .fn()
      .mockRejectedValue(new Error("db down"));
    await expect(registered().run({ name: "events" })).rejects.toThrow();
    expect(tasks.finish).not.toHaveBeenCalled();
  });

  it("ignores a task the code no longer has", async () => {
    await registered().run({ name: "messages" });
    expect(tasks.finish).not.toHaveBeenCalled();
    expect(await registered().source.reopen({ name: "messages" })).toBe(false);
    expect(await registered().source.stateOf({ name: "messages" })).toBe(
      "gone",
    );
    expect(tasks.reopen).not.toHaveBeenCalled();
  });

  it("a known task can be redriven, and its failure is a dead letter", async () => {
    const { source } = registered();
    expect(await source.reopen({ name: "events" })).toBe(true);
    expect(tasks.reopen).toHaveBeenCalledWith("events");
    expect(await source.stateOf({ name: "events" })).toBe("done");
    const failure = { key: "events" } as QueueFailure<MaintenanceWork>;
    await source.fail(failure);
    expect(deadLetters.record).toHaveBeenCalledWith(failure);
  });
});
