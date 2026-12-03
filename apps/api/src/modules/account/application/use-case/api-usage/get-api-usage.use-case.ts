import { inject, injectable } from "tsyringe";
import type { ApiUsageDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import {
  hourOf,
  type IApiUsageRepository,
} from "@modules/account/domain/repository/api-usage-repository.interface";

const HOURS = 24;
const HOUR_MS = 60 * 60 * 1000;

/**
 * The requests of the account's tokens in the last 24 hours, hour by hour: the
 * current hour and the 23 before it. An hour with none is a zero.
 */
@injectable()
export class GetApiUsageUseCase {
  constructor(
    @inject(DI_TOKENS.ApiUsageRepository)
    private readonly apiUsageRepository: IApiUsageRepository,
  ) {}

  async execute(accountId: string, now = new Date()): Promise<ApiUsageDTO> {
    const first = hourOf(now).getTime() - (HOURS - 1) * HOUR_MS;
    const rows = await this.apiUsageRepository.hourly(
      accountId,
      new Date(first),
    );
    const hourly = new Array<number>(HOURS).fill(0);
    for (const { hour, count } of rows) {
      const index = Math.round((hour.getTime() - first) / HOUR_MS);
      if (index >= 0 && index < HOURS) hourly[index] = count;
    }
    return {
      requests24h: hourly.reduce((sum, count) => sum + count, 0),
      hourly,
    };
  }
}
