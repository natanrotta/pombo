import {
  type ApiUsageHour,
  hourOf,
  type IApiUsageRepository,
} from "@modules/account/domain/repository/api-usage-repository.interface";

/** In-memory request counts for specs. */
export class InMemoryApiUsageRepository implements IApiUsageRepository {
  private readonly counts = new Map<string, number>();

  async addInternal(
    accountId: string,
    hour: Date,
    count: number,
  ): Promise<void> {
    const key = `${accountId}|${hourOf(hour).toISOString()}`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + count);
  }

  async hourly(accountId: string, since: Date): Promise<ApiUsageHour[]> {
    const from = hourOf(since).getTime();
    return [...this.counts.entries()]
      .map(([key, count]) => {
        const [account, hour] = key.split("|") as [string, string];
        return { account, hour: new Date(hour), count };
      })
      .filter(
        ({ account, hour }) => account === accountId && hour.getTime() >= from,
      )
      .sort((a, b) => a.hour.getTime() - b.hour.getTime())
      .map(({ hour, count }) => ({ hour, count }));
  }

  async purgeInternal(before: Date): Promise<number> {
    let deleted = 0;
    for (const key of [...this.counts.keys()]) {
      if (new Date(key.split("|")[1]!).getTime() < before.getTime()) {
        this.counts.delete(key);
        deleted++;
      }
    }
    return deleted;
  }
}
