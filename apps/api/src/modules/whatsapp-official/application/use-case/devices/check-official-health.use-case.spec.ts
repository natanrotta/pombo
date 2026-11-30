import type { OfficialDeviceStatus } from "@pingo/shared-types";
import type { MetaHealth } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeCredentials } from "@modules/whatsapp-official/test/official.factory";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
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

function setup(status: OfficialDeviceStatus = "ACTIVE") {
  const context = makeOfficialContext();
  const { accounts, meta, official } = context;
  accounts.findCredentialsInternal.mockResolvedValue(
    makeCredentials({ status }),
  );
  const sut = new CheckOfficialHealthUseCase(accounts, meta, official);
  return { ...context, execute: () => sut.execute("device-1") };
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

  it("a failure of ours is tried again", async () => {
    const { execute, accounts } = setup();
    accounts.saveHealthInternal.mockRejectedValue(new Error("no database"));
    await expect(execute()).rejects.toThrow("no database");
  });
});
