import { InMemoryApiUsageRepository } from "@modules/account/test/in-memory-api-usage.repository";
import { GetApiUsageUseCase } from "./get-api-usage.use-case";

describe("GetApiUsageUseCase", () => {
  const now = new Date("2026-12-03T15:20:00Z");
  let usage: InMemoryApiUsageRepository;
  let sut: GetApiUsageUseCase;

  beforeEach(() => {
    usage = new InMemoryApiUsageRepository();
    sut = new GetApiUsageUseCase(usage);
  });

  it("returns 24 hours, oldest first, the last being the current one", async () => {
    await usage.addInternal("a", new Date("2026-12-03T15:01:00Z"), 1);
    await usage.addInternal("a", new Date("2026-12-03T15:19:00Z"), 1);
    await usage.addInternal("a", new Date("2026-12-02T16:59:00Z"), 1); // 23 hours ago
    await usage.addInternal("a", new Date("2026-12-03T03:30:00Z"), 1);

    const { hourly, requests24h } = await sut.execute("a", now);

    expect(hourly).toHaveLength(24);
    expect(hourly[0]).toBe(1);
    expect(hourly[11]).toBe(1); // 03:00
    expect(hourly[23]).toBe(2);
    expect(requests24h).toBe(4);
  });

  it("leaves out what is older than the window, and other accounts", async () => {
    await usage.addInternal("a", new Date("2026-12-02T15:59:00Z"), 1); // 24 hours ago
    await usage.addInternal("b", new Date("2026-12-03T15:00:00Z"), 1);

    expect(await sut.execute("a", now)).toEqual({
      requests24h: 0,
      hourly: new Array(24).fill(0),
    });
  });
});
