import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import {
  hourOf,
  type IApiUsageRepository,
} from "@modules/account/domain/repository/api-usage-repository.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** How many (account, hour) counts wait in memory at most, between flushes. */
export const API_USAGE_MAX_KEYS = 10_000;

/**
 * Counts the authenticated requests of `/api/v1` and `/api/mcp` in memory, per
 * account and hour, and writes them in a flush: one statement per account and
 * hour, never one per request. A process keeps at most `API_USAGE_MAX_KEYS`
 * counts; a request past that is dropped and the drops are logged (a number,
 * nothing else).
 *
 * A count whose write fails goes back into memory, added to what came since,
 * and is written by the next flush (within the same bound). Only one flush
 * runs at a time; a call during one waits for it.
 */
@injectable()
export class ApiUsageRecorder {
  private counts = new Map<string, number>();
  private dropped = 0;
  private flushing: Promise<void> | null = null;

  constructor(
    @inject(DI_TOKENS.ApiUsageRepository)
    private readonly repository: IApiUsageRepository,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  /** One request of the account, now. Synchronous: it never delays one. */
  record(accountId: string, at = new Date()): void {
    this.add(`${accountId}|${hourOf(at).toISOString()}`, 1);
  }

  /** The counts waiting to be written, for the specs. */
  get pending(): number {
    return this.counts.size;
  }

  flush(): Promise<void> {
    this.flushing ??= this.write().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private add(key: string, count: number): void {
    const current = this.counts.get(key);
    if (current !== undefined) {
      this.counts.set(key, current + count);
    } else if (this.counts.size < API_USAGE_MAX_KEYS) {
      this.counts.set(key, count);
    } else {
      this.dropped += count;
    }
  }

  private async write(): Promise<void> {
    const batch = this.counts;
    this.counts = new Map();
    let failed = 0;
    for (const [key, count] of batch) {
      const [accountId, hour] = key.split("|") as [string, string];
      try {
        await this.repository.addInternal(accountId, new Date(hour), count);
      } catch (error) {
        failed++;
        this.add(key, count);
        if (failed === 1) {
          this.logger.warn(
            { message: error instanceof Error ? error.message : String(error) },
            "api request counts not written, kept for the next flush",
          );
        }
      }
    }
    if (this.dropped > 0) {
      this.logger.warn(
        { dropped: this.dropped, limit: API_USAGE_MAX_KEYS },
        "api request counts dropped: too many waiting",
      );
      this.dropped = 0;
    }
  }
}
