import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { RegisterOfficialDeviceUseCase } from "./register-official-device.use-case";
import { OfficialSignupUseCase } from "./official-signup.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const { meta, official, logger } = context;
  const register = {
    execute: vi
      .fn<RegisterOfficialDeviceUseCase["execute"]>()
      .mockResolvedValue({ id: "device-1", webhookSecret: "secret" }),
  };
  const sut = new OfficialSignupUseCase(
    meta,
    new MetaTokenService(meta, context.config, logger),
    official,
    register as unknown as RegisterOfficialDeviceUseCase,
  );
  return { ...context, sut, register };
}

const number = { name: "Loja", businessId: "100", phoneId: "200" };

describe("OfficialSignupUseCase", () => {
  it("exchanges a user's token for one that lasts", async () => {
    const { sut, meta, register } = setup();
    await sut.execute("account-1", "user-1", {
      ...number,
      accessToken: "short-lived",
    });
    expect(meta.callsTo("exchangeLogin")).toEqual([["short-lived"]]);
    expect(register.execute).toHaveBeenCalledWith("account-1", "user-1", {
      ...number,
      token: "long-lived-token-0123456789",
    });
  });

  it("registers nothing when Meta refuses the login", async () => {
    const { sut, meta, register } = setup();
    meta.answer("exchangeLogin", new MetaApiError(100, null));
    await expect(
      sut.execute("account-1", "user-1", { ...number, accessToken: "used" }),
    ).rejects.toMatchObject({ code: ErrorCodes.OFFICIAL_TOKEN_INVALID });
    expect(register.execute).not.toHaveBeenCalled();
  });

  it("does nothing while the official API is off", async () => {
    const { sut, meta } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
    await expect(
      sut.execute("account-1", "user-1", {
        ...number,
        accessToken: "short-lived",
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.OFFICIAL_DISABLED });
    expect(meta.calls).toEqual([]);
  });
});
