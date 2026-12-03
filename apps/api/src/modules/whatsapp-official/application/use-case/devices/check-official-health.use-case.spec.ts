import type { OfficialDeviceStatus } from "@pingo/shared-types";
import type { MetaHealth } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import type { OfficialCredentials } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { makeCredentials } from "@modules/whatsapp-official/test/official.factory";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";
import { CheckOfficialHealthUseCase } from "./check-official-health.use-case";

const makeHealth = (overrides: Partial<MetaHealth> = {}): MetaHealth => ({
  id: "200",
  displayPhoneNumber: "+55 11 99999-0000",
  verifiedName: "Loja",
  qualityRating: "YELLOW",
  canSend: "AVAILABLE",
  errorCode: null,
  ...overrides,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-03-01T12:00:00Z");
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

function setup(
  status: OfficialDeviceStatus = "ACTIVE",
  credentials: Partial<OfficialCredentials> = {},
) {
  const context = makeOfficialContext();
  const { accounts, meta, official, config, logger } = context;
  accounts.findCredentialsInternal.mockResolvedValue(
    makeCredentials({ status, ...credentials }),
  );
  const sut = new CheckOfficialHealthUseCase(
    accounts,
    meta,
    official,
    config,
    logger,
  );
  return { ...context, execute: () => sut.execute("device-1", NOW) };
}

describe("CheckOfficialHealthUseCase", () => {
  it("does nothing for a device that was deleted", async () => {
    const { execute, accounts, meta } = setup();
    accounts.findCredentialsInternal.mockResolvedValue(null);
    await execute();
    expect(meta.calls).toEqual([]);
  });

  it.each(["ACTIVE", "PENDING_WEBHOOK"] as const)(
    "saves what Meta says, and %s stays as it is",
    async (status) => {
      const { execute, accounts, meta } = setup(status);
      const health = makeHealth();
      meta.answer("getHealth", health);
      await execute();

      expect(meta.callsTo("getHealth")).toEqual([["meta-token", "200"]]);
      expect(accounts.saveHealthInternal).toHaveBeenCalledWith(
        "device-1",
        health,
        expect.any(Date),
      );
      expect(accounts.setStatusInternal).not.toHaveBeenCalled();
      expect(accounts.recoverInternal).not.toHaveBeenCalled();
    },
  );

  it.each([
    [131042, "payment_issue"],
    [141006, "account_blocked"], // only the health check has this one
    [null, "account_blocked"],
  ])("BLOCKED with %s is %s", async (errorCode, reason) => {
    const { execute, accounts, meta } = setup();
    const health = makeHealth({ canSend: "BLOCKED", errorCode });
    meta.answer("getHealth", health);
    await execute();

    expect(accounts.saveHealthInternal).toHaveBeenCalledOnce();
    expect(accounts.setStatusInternal).toHaveBeenCalledExactlyOnceWith(
      ["device-1"],
      "BLOCKED",
      reason,
    );
    expect(accounts.recoverInternal).not.toHaveBeenCalled();
  });

  it("a blocked one that is still blocked does not recover", async () => {
    const { execute, accounts, meta } = setup("BLOCKED");
    meta.answer("getHealth", makeHealth({ canSend: "BLOCKED" }));
    await execute();
    expect(accounts.recoverInternal).not.toHaveBeenCalled();
  });

  it("LIMITED can still send", async () => {
    const { execute, accounts, meta } = setup();
    const health = makeHealth({ canSend: "LIMITED", errorCode: 141010 });
    meta.answer("getHealth", health);
    await execute();
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();
  });

  it.each([
    ["BLOCKED", "AVAILABLE"],
    ["BLOCKED", "LIMITED"],
    ["CREDENTIALS_INVALID", "AVAILABLE"],
  ] as const)("%s recovers when it is %s", async (status, canSend) => {
    const { execute, accounts, meta } = setup(status);
    meta.answer("getHealth", makeHealth({ canSend }));
    await execute();
    expect(accounts.recoverInternal).toHaveBeenCalledExactlyOnceWith(
      "device-1",
    );
  });

  it("a token that does not work any more is saved, and is not a failed job", async () => {
    const { execute, accounts, meta } = setup();
    meta.answer("getHealth", new MetaApiError(190, null));
    await expect(execute()).resolves.toBeUndefined();
    expect(accounts.setStatusInternal).toHaveBeenCalledWith(
      ["device-1", "device-2"],
      "CREDENTIALS_INVALID",
      "auth_invalid",
    );
    expect(accounts.saveHealthInternal).not.toHaveBeenCalled();
  });

  it("without an answer, nothing changes", async () => {
    const { execute, accounts, meta } = setup("BLOCKED");
    meta.answer("getHealth", new MetaUnreachableError(true));
    await expect(execute()).resolves.toBeUndefined();
    expect(accounts.saveHealthInternal).not.toHaveBeenCalled();
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();
    expect(accounts.recoverInternal).not.toHaveBeenCalled();
  });

  describe("a token that expires", () => {
    const old = {
      tokenExpiresAt: daysFromNow(50),
      tokenCheckedAt: daysFromNow(-8),
    };
    const inspected = (expiresAt: Date | null, appId = "app-1") => ({
      isValid: true,
      appId,
      expiresAt,
      scopes: [],
      targets: {},
    });

    it("is renewed once a week, and the new one is saved", async () => {
      const { execute, accounts, meta, logger } = setup("ACTIVE", old);
      meta.answer("getHealth", makeHealth());
      meta.answer("exchangeLogin", "renewed-token-0123456789");
      meta.answer("inspectToken", inspected(daysFromNow(60)));
      await execute();

      expect(meta.callsTo("exchangeLogin")).toEqual([["meta-token"]]);
      expect(accounts.renewTokenInternal).toHaveBeenCalledExactlyOnceWith(
        "official-account-1",
        { token: "renewed-token-0123456789", expiresAt: daysFromNow(60) },
        old.tokenCheckedAt,
      );
      expect(loggedText(logger)).not.toContain("renewed-token");
    });

    it.each([
      ["was renewed this week", { tokenCheckedAt: daysFromNow(-6) }],
      ["never expires", { tokenExpiresAt: null }],
      ["cannot be opened", { token: null }],
    ])("is left alone when it %s", async (_, credentials) => {
      const { execute, accounts, meta } = setup("ACTIVE", {
        ...old,
        ...credentials,
      });
      meta.answer("getHealth", makeHealth());
      await execute();
      expect(meta.callsTo("exchangeLogin")).toEqual([]);
      expect(accounts.renewTokenInternal).not.toHaveBeenCalled();
    });

    it.each([
      ["ends no later", inspected(daysFromNow(50))],
      ["is of another app", inspected(daysFromNow(60), "app-2")],
    ])(
      "keeps the one it has when what Meta gives %s, and waits a week",
      async (_, info) => {
        const { execute, accounts, meta } = setup("ACTIVE", old);
        meta.answer("getHealth", makeHealth());
        meta.answer("inspectToken", info);
        await execute();
        expect(accounts.renewTokenInternal).toHaveBeenCalledExactlyOnceWith(
          "official-account-1",
          null,
          old.tokenCheckedAt,
        );
      },
    );

    it("a refusal to renew says nothing of the device", async () => {
      const { execute, accounts, meta } = setup("ACTIVE", old);
      meta.answer("getHealth", makeHealth());
      meta.answer("exchangeLogin", new MetaApiError(190, null));
      await expect(execute()).resolves.toBeUndefined();
      expect(accounts.setStatusInternal).not.toHaveBeenCalled();
      expect(accounts.renewTokenInternal).toHaveBeenCalledExactlyOnceWith(
        "official-account-1",
        null,
        old.tokenCheckedAt,
      );
    });

    it("is not renewed when Meta refuses the token it has", async () => {
      const { execute, accounts, meta } = setup("ACTIVE", old);
      meta.answer("getHealth", new MetaApiError(190, null));
      await execute();
      expect(meta.callsTo("exchangeLogin")).toEqual([]);
      expect(accounts.renewTokenInternal).not.toHaveBeenCalled();
    });
  });

  it("a failure of ours is tried again", async () => {
    const { execute, accounts } = setup();
    accounts.saveHealthInternal.mockRejectedValue(new Error("no database"));
    await expect(execute()).rejects.toThrow("no database");
  });
});
