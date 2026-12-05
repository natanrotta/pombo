import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { logger } from "@core/http/logger";
import { CheckOfficialHealthUseCase } from "@modules/whatsapp-official/application/use-case/devices";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";

/** How often the loop looks for checks that were asked for. */
export const OFFICIAL_HEALTH_INTERVAL_MS = 5_000;
/** Checks per round, in each process. */
export const OFFICIAL_HEALTH_BATCH = 5;

/**
 * The checks that Meta's webhook asks for, when something of a WABA changes
 * (`health_checked_at` back to null). Nothing checks by the clock: a person
 * asks for a check on the device's page, in the request. Taking a check marks
 * it done (SKIP LOCKED, so processes never share one); one that fails is not
 * tried again by itself, and the device keeps the health it had.
 */
export async function runOfficialHealthChecks(): Promise<void> {
  const accounts = container.resolve<IOfficialAccountsRepository>(
    DI_TOKENS.OfficialAccountsRepository,
  );
  const deviceIds = await accounts.claimHealthChecksInternal(
    new Date(),
    OFFICIAL_HEALTH_BATCH,
  );
  for (const deviceId of deviceIds) {
    try {
      await container.resolve(CheckOfficialHealthUseCase).execute(deviceId);
    } catch (error) {
      logger.warn(
        { deviceId, error: error instanceof Error ? error.name : "unknown" },
        "the health of an official device was not checked",
      );
    }
  }
}
