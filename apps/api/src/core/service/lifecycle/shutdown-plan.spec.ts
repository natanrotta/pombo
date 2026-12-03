import type { DependencyContainer } from "tsyringe";
import { buildShutdownPlan } from "./shutdown-plan";
import { DI_TOKENS } from "@core/container/tokens";

const rateLimitStore = vi.hoisted(() => ({ shutdown: vi.fn() }));
vi.mock("@core/http/middlewares/rate-limit-store", () => ({
  shutdownRateLimitStore: rateLimitStore.shutdown,
}));

describe("buildShutdownPlan", () => {
  const providers = {
    [DI_TOKENS.QueueProvider]: {
      shutdown: vi.fn().mockResolvedValue(undefined),
    },
    [DI_TOKENS.EventBus]: { shutdown: vi.fn().mockResolvedValue(undefined) },
    [DI_TOKENS.DeviceEventsListener]: {
      shutdown: vi.fn().mockResolvedValue(undefined),
    },
    [DI_TOKENS.LiveEventsListener]: {
      shutdown: vi.fn().mockResolvedValue(undefined),
    },
    [DI_TOKENS.CacheProvider]: {
      disconnect: vi.fn().mockResolvedValue(undefined),
    },
  } as const;
  const resolve = vi.fn(
    (token: string) => providers[token as keyof typeof providers],
  );
  const container = { resolve } as unknown as Pick<
    DependencyContainer,
    "resolve"
  >;
  const stopBackgroundJobs = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    rateLimitStore.shutdown.mockResolvedValue(undefined);
  });

  it("drains HTTP first, closing the live streams with it, then the background jobs, then the queues, then the remaining Redis clients", () => {
    const server = { close: vi.fn((cb?: (err?: Error) => void) => cb?.()) };
    const plan = buildShutdownPlan({
      container,
      server: server as never,
      stopBackgroundJobs,
    });

    expect(plan.map((stage) => stage.map((step) => step.name))).toEqual([
      ["http-server", "live-events"],
      ["background-jobs", "device-events"],
      ["queue", "event-bus"],
      ["cache", "rate-limit-store"],
    ]);
  });

  it("resolves providers lazily — building the plan touches nothing", () => {
    const server = { close: vi.fn() };
    buildShutdownPlan({
      container,
      server: server as never,
      stopBackgroundJobs,
    });
    expect(resolve).not.toHaveBeenCalled();
    expect(server.close).not.toHaveBeenCalled();
  });

  it("running every step closes the server and every provider exactly once", async () => {
    const server = { close: vi.fn((cb?: (err?: Error) => void) => cb?.()) };
    const plan = buildShutdownPlan({
      container,
      server: server as never,
      stopBackgroundJobs,
    });

    for (const stage of plan)
      await Promise.all(stage.map((step) => step.run()));

    expect(server.close).toHaveBeenCalledTimes(1);
    expect(stopBackgroundJobs).toHaveBeenCalledTimes(1);
    expect(providers[DI_TOKENS.QueueProvider].shutdown).toHaveBeenCalledTimes(
      1,
    );
    expect(
      providers[DI_TOKENS.DeviceEventsListener].shutdown,
    ).toHaveBeenCalledTimes(1);
    expect(
      providers[DI_TOKENS.LiveEventsListener].shutdown,
    ).toHaveBeenCalledTimes(1);
    expect(providers[DI_TOKENS.EventBus].shutdown).toHaveBeenCalledTimes(1);
    expect(providers[DI_TOKENS.CacheProvider].disconnect).toHaveBeenCalledTimes(
      1,
    );
    expect(rateLimitStore.shutdown).toHaveBeenCalledTimes(1);
  });

  it("treats a server that never started listening as already closed", async () => {
    const notRunning = Object.assign(new Error("not running"), {
      code: "ERR_SERVER_NOT_RUNNING",
    });
    const server = {
      close: vi.fn((cb?: (err?: Error) => void) => cb?.(notRunning)),
    };
    const plan = buildShutdownPlan({
      container,
      server: server as never,
      stopBackgroundJobs,
    });

    await expect(plan[0]![0]!.run()).resolves.toBeUndefined();
  });

  it("surfaces any other server.close error", async () => {
    const server = {
      close: vi.fn((cb?: (err?: Error) => void) => cb?.(new Error("EBUSY"))),
    };
    const plan = buildShutdownPlan({
      container,
      server: server as never,
      stopBackgroundJobs,
    });

    await expect(plan[0]![0]!.run()).rejects.toThrow("EBUSY");
  });
});
