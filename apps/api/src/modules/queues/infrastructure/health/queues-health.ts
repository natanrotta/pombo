import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";

interface QueuesHealth {
  /** Of all the queues. Anybody can read it, so it does not say which fail. */
  deadLetters: number;
}

/** The route is public, so its work must not grow with the requests. */
const CACHE_MS = 5000;
let cache: { until: number; result: Promise<QueuesHealth | null> } | null =
  null;

/** For `GET /api/health`: information, not a liveness gate. `null` when the
 *  database did not answer. It never throws. */
export function getQueuesHealth(): Promise<QueuesHealth | null> {
  if (!cache || Date.now() >= cache.until) {
    cache = {
      until: Date.now() + CACHE_MS,
      result: container
        .resolve<IDeadLettersRepository>(DI_TOKENS.DeadLettersRepository)
        .countOpen()
        .then((open) => ({
          deadLetters: Object.values(open).reduce((sum, n) => sum + n, 0),
        }))
        .catch(() => null),
    };
  }
  return cache.result;
}
