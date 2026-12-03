import type { ExpiringOfficialToken } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { RenewOfficialTokensUseCase } from "./renew-official-tokens.use-case";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-03-01T03:00:00Z");
const days = (count: number) => new Date(NOW.getTime() + count * DAY_MS);

const expiring = (
  overrides: Partial<ExpiringOfficialToken> = {},
): ExpiringOfficialToken => ({
  officialAccountId: "official-account-1",
  token: "meta-token",
  expiresAt: days(8),
  savedAt: days(-52),
  ...overrides,
});
const inspected = (expiresAt: Date | null, appId = "app-1") => ({
  isValid: true,
  appId,
  expiresAt,
  scopes: [],
  targets: {},
});

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const { accounts, meta, logger } = context;
  const sut = new RenewOfficialTokensUseCase(
    accounts,
    meta,
    context.config,
    logger,
  );
  return { ...context, execute: () => sut.execute(NOW) };
}

describe("RenewOfficialTokensUseCase", () => {
  it("reads only the tokens that end within 10 days, and renews them", async () => {
    const { execute, accounts, meta, logger } = setup();
    const current = expiring();
    accounts.listExpiringTokensInternal.mockResolvedValue([current]);
    meta.answer("exchangeLogin", "renewed-token-0123456789");
    meta.answer("inspectToken", inspected(days(60)));

    await expect(execute()).resolves.toBe(1);

    expect(accounts.listExpiringTokensInternal).toHaveBeenCalledWith(
      NOW,
      days(10),
      expect.any(Number),
    );
    expect(meta.callsTo("exchangeLogin")).toEqual([["meta-token"]]);
    expect(accounts.renewTokenInternal).toHaveBeenCalledExactlyOnceWith(
      "official-account-1",
      { token: "renewed-token-0123456789", expiresAt: days(60) },
      current.savedAt,
    );
    expect(loggedText(logger)).not.toContain("renewed-token");
    expect(loggedText(logger)).not.toContain("meta-token");
  });

  it("calls Meta for nothing when no token is close to its end", async () => {
    const { execute, meta } = setup();
    await expect(execute()).resolves.toBe(0);
    expect(meta.calls).toEqual([]);
  });

  it.each([
    ["ends no later", inspected(days(8))],
    ["is of another app", inspected(days(60), "app-2")],
    ["is not valid", { ...inspected(days(60)), isValid: false }],
  ])("keeps the one it has when what Meta gives %s", async (_, info) => {
    const { execute, accounts, meta } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([expiring()]);
    meta.answer("inspectToken", info);
    await expect(execute()).resolves.toBe(0);
    expect(accounts.renewTokenInternal).not.toHaveBeenCalled();
  });

  it.each([
    ["refuses", new MetaApiError(190, null)],
    ["does not answer", new MetaUnreachableError(true)],
  ])(
    "goes on to the next account when Meta %s, and marks no device",
    async (_, error) => {
      const { execute, accounts, meta } = setup();
      accounts.listExpiringTokensInternal.mockResolvedValue([
        expiring({ officialAccountId: "a" }),
        expiring({ officialAccountId: "b" }),
      ]);
      meta.answer("exchangeLogin", error, "renewed-token-0123456789");
      meta.answer("inspectToken", inspected(days(60)));

      await expect(execute()).resolves.toBe(1);
      expect(accounts.renewTokenInternal).toHaveBeenCalledExactlyOnceWith(
        "b",
        expect.anything(),
        expect.any(Date),
      );
      expect(accounts.setStatusInternal).not.toHaveBeenCalled();
    },
  );

  it("does not count one that somebody replaced meanwhile", async () => {
    const { execute, accounts, meta } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([expiring()]);
    meta.answer("inspectToken", inspected(days(60)));
    accounts.renewTokenInternal.mockResolvedValue(false);
    await expect(execute()).resolves.toBe(0);
  });

  it("skips a token that cannot be opened", async () => {
    const { execute, accounts, meta } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([
      expiring({ token: null }),
    ]);
    await expect(execute()).resolves.toBe(0);
    expect(meta.calls).toEqual([]);
  });

  it("does nothing while the official API is off", async () => {
    const { execute, accounts } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
    await expect(execute()).resolves.toBe(0);
    expect(accounts.listExpiringTokensInternal).not.toHaveBeenCalled();
  });

  it("one account that fails does not keep the others waiting", async () => {
    const { execute, accounts, meta, logger } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([
      expiring({ officialAccountId: "a" }),
      expiring({ officialAccountId: "b" }),
    ]);
    meta.answer("exchangeLogin", "renewed-token-0123456789");
    meta.answer("inspectToken", inspected(days(60)));
    accounts.renewTokenInternal
      .mockRejectedValueOnce(new Error("no db"))
      .mockResolvedValue(true);

    await expect(execute()).resolves.toBe(1);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      { officialAccountId: "a", error: "no db" },
      "official token renewal failed",
    );
  });

  it("fails the night when no account could be renewed, to be tried again", async () => {
    const { execute, accounts, meta } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([expiring()]);
    meta.answer("exchangeLogin", "renewed-token-0123456789");
    meta.answer("inspectToken", inspected(days(60)));
    accounts.renewTokenInternal.mockRejectedValue(new Error("no db"));
    await expect(execute()).rejects.toThrow("no token could be renewed");
  });

  it("a failure of ours is not hidden", async () => {
    const { execute, accounts } = setup();
    accounts.listExpiringTokensInternal.mockRejectedValue(new Error("no db"));
    await expect(execute()).rejects.toThrow("no db");
  });
});
