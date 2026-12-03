import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { ApiUsageRecorder } from "@modules/account/application/service/api-usage-recorder";

/** How often the counted API requests are written. */
export const API_USAGE_FLUSH_INTERVAL_MS = 10_000;

/** Writes the API requests counted since the last flush. */
export async function flushApiUsage(): Promise<void> {
  await container.resolve<ApiUsageRecorder>(DI_TOKENS.ApiUsageRecorder).flush();
}
