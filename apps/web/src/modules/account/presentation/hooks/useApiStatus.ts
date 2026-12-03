import { useQuery } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import type { ApiUsage } from "@/modules/account/domain/entities/ApiToken";

export interface ApiStatus {
  usage: ApiUsage;
  /** How long this browser waited for the API to answer the usage, in ms. */
  latencyMs: number;
}

/**
 * The API's state as this screen can honestly tell it: it answers (the usage
 * came back), how long that took from here, and the account's requests in the
 * last 24 hours. Asked again every 30 seconds while the screen is open.
 */
export function useApiStatus() {
  return useQuery({
    queryKey: queryKeys.account.apiUsage(),
    queryFn: async ({ signal }): Promise<ApiStatus> => {
      const started = performance.now();
      const usage = await repositories.account.getApiUsage(signal);
      return { usage, latencyMs: Math.round(performance.now() - started) };
    },
    refetchInterval: STALE_TIMES.subscription,
  });
}
