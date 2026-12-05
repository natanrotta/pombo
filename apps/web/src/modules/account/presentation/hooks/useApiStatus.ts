import { useQuery } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";

export interface ApiStatus {
  /** How long this browser waited for the API to answer, in ms. */
  latencyMs: number;
}

/**
 * The API's state as this screen can honestly tell it: it answers its health
 * check, and how long that took from here. Asked again every 30 seconds while
 * the screen is open.
 */
export function useApiStatus() {
  return useQuery({
    queryKey: queryKeys.account.apiHealth(),
    queryFn: async ({ signal }): Promise<ApiStatus> => {
      const started = performance.now();
      await repositories.account.checkHealth(signal);
      return { latencyMs: Math.round(performance.now() - started) };
    },
    refetchInterval: STALE_TIMES.subscription,
  });
}
