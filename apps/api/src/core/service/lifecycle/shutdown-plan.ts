import type { Server } from "node:http";
import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { shutdownRateLimitStore } from "@core/http/middlewares/rate-limit-store";
import type { IDeviceEventsListener } from "@modules/events/domain/provider/device-events-listener.interface";
import type { ILiveEventsListener } from "@modules/events/domain/provider/live-events-listener.interface";
import type {
  ICacheProvider,
  IEventBus,
  IQueueProvider,
} from "@shared/provider";
import type { ShutdownPlan } from "./graceful-shutdown";

export interface ShutdownPlanDeps {
  readonly container: Pick<DependencyContainer, "resolve">;
  readonly server: Pick<Server, "close">;
  /** Stops the background jobs and waits for the run in progress. */
  readonly stopBackgroundJobs: () => Promise<void>;
}

const closeServer = (server: Pick<Server, "close">): Promise<void> =>
  new Promise((resolve, reject) => {
    server.close((error) => {
      // A fatal during boot can hit this before `listen` — not a teardown failure.
      if (
        error &&
        (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING"
      ) {
        reject(error);
        return;
      }
      resolve();
    });
  });

/**
 * The API's teardown order. Providers are resolved lazily (at shutdown time)
 * so building the plan at boot never instantiates a connection.
 */
export function buildShutdownPlan({
  container,
  server,
  stopBackgroundJobs,
}: ShutdownPlanDeps): ShutdownPlan {
  return [
    // 1. Stop accepting connections and drain in-flight requests FIRST, so no
    //    request below finds its queue/cache yanked away mid-flight. The live
    //    streams never end by themselves: they are closed, so the drain can
    //    finish (the browsers reconnect to another replica).
    [
      { name: "http-server", run: () => closeServer(server) },
      {
        name: "live-events",
        run: () =>
          container
            .resolve<ILiveEventsListener>(DI_TOKENS.LiveEventsListener)
            .shutdown(),
      },
    ],
    // 2. The timers: alerts, sweeps and retention. And the new events.
    [
      { name: "background-jobs", run: stopBackgroundJobs },
      {
        name: "device-events",
        run: () =>
          container
            .resolve<IDeviceEventsListener>(DI_TOKENS.DeviceEventsListener)
            .shutdown(),
      },
    ],
    // 3. The jobs in progress, then everything else on Redis.
    [
      {
        name: "queue",
        run: () =>
          container.resolve<IQueueProvider>(DI_TOKENS.QueueProvider).shutdown(),
      },
      {
        name: "event-bus",
        run: () => container.resolve<IEventBus>(DI_TOKENS.EventBus).shutdown(),
      },
    ],
    // 4. The remaining Redis clients.
    [
      {
        name: "cache",
        run: () =>
          container
            .resolve<ICacheProvider>(DI_TOKENS.CacheProvider)
            .disconnect(),
      },
      { name: "rate-limit-store", run: shutdownRateLimitStore },
    ],
  ];
}
