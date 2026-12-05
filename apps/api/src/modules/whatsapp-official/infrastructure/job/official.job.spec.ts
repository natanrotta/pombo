import { DI_TOKENS } from "@core/container/tokens";
import { logger } from "@core/http/logger";
import { CheckOfficialHealthUseCase } from "@modules/whatsapp-official/application/use-case/devices";
import { mockOfficialAccountsRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { OFFICIAL_HEALTH_BATCH, runOfficialHealthChecks } from "./official.job";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));
vi.mock("@core/http/logger", () => ({ logger: { warn: vi.fn() } }));

describe("runOfficialHealthChecks", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const check = { execute: vi.fn() };
  let accounts: ReturnType<typeof mockOfficialAccountsRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now });
    accounts = mockOfficialAccountsRepository();
    check.execute.mockResolvedValue(undefined);
    registry
      .set(DI_TOKENS.OfficialAccountsRepository, accounts)
      .set(CheckOfficialHealthUseCase, check);
  });
  afterEach(() => vi.useRealTimers());

  it("takes a few checks that were asked for, and runs them", async () => {
    accounts.claimHealthChecksInternal.mockResolvedValue(["d-1", "d-2"]);
    await runOfficialHealthChecks();
    expect(accounts.claimHealthChecksInternal).toHaveBeenCalledExactlyOnceWith(
      now,
      OFFICIAL_HEALTH_BATCH,
    );
    expect(check.execute.mock.calls).toEqual([["d-1"], ["d-2"]]);
  });

  it("a check that fails does not stop the others", async () => {
    accounts.claimHealthChecksInternal.mockResolvedValue(["d-1", "d-2"]);
    check.execute.mockRejectedValueOnce(new TypeError("offline"));
    await expect(runOfficialHealthChecks()).resolves.toBeUndefined();
    expect(check.execute).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith(
      { deviceId: "d-1", error: "TypeError" },
      expect.any(String),
    );
  });
});
