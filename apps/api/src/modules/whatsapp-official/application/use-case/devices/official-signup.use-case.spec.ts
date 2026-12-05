import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { SealedSession } from "@shared/util/sealed-session";
import { fakeContentCipher, InMemoryCacheProvider } from "@test/mocks";
import { OFFICIAL_SIGNUP_SESSION } from "./list-signup-numbers.use-case";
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
  const cache = new InMemoryCacheProvider();
  const cipher = fakeContentCipher();
  const sut = new OfficialSignupUseCase(
    meta,
    new MetaTokenService(meta, context.config, logger),
    official,
    register as unknown as RegisterOfficialDeviceUseCase,
    cache,
    cipher,
  );
  const sessions = new SealedSession(cache, cipher, OFFICIAL_SIGNUP_SESSION);
  return { ...context, sut, register, sessions };
}

const number = { name: "Loja", businessId: "100", phoneId: "200" };

describe("OfficialSignupUseCase", () => {
  it("registers the number with the token that the code becomes", async () => {
    const { sut, meta, register } = setup();
    meta.answer("exchangeLogin", "system-user-token-0123456789");

    await expect(
      sut.execute("account-1", "user-1", { ...number, code: "the-code" }),
    ).resolves.toEqual({ id: "device-1", webhookSecret: "secret" });
    expect(meta.callsTo("exchangeLogin")).toEqual([["the-code"]]);
    expect(register.execute).toHaveBeenCalledWith("account-1", "user-1", {
      ...number,
      token: "system-user-token-0123456789",
    });
  });

  it("registers the number picked with the token the listing kept", async () => {
    const { sut, meta, register, sessions } = setup();
    const signupId = await sessions.save("account-1", "system-token");
    await sut.execute("account-1", "user-1", { ...number, signupId });

    expect(meta.callsTo("exchangeLogin")).toEqual([]);
    expect(register.execute).toHaveBeenCalledWith(
      "account-1",
      "user-1",
      expect.objectContaining({ token: "system-token" }),
    );
    await expect(sessions.read("account-1", signupId)).resolves.toBeNull();
  });

  it("keeps the login when the registration fails, to pick again", async () => {
    const { sut, register, sessions } = setup();
    const signupId = await sessions.save("account-1", "system-token");
    register.execute.mockRejectedValue(new Error("in use"));
    await expect(
      sut.execute("account-1", "user-1", { ...number, signupId }),
    ).rejects.toThrow("in use");
    await expect(sessions.read("account-1", signupId)).resolves.toBe(
      "system-token",
    );
  });

  it("says the login expired when the listing kept nothing for the account", async () => {
    const { sut, register, sessions } = setup();
    const signupId = await sessions.save("account-2", "system-token");
    await expect(
      sut.execute("account-1", "user-1", { ...number, signupId }),
    ).rejects.toMatchObject({ code: ErrorCodes.SIGNUP_SESSION_EXPIRED });
    expect(register.execute).not.toHaveBeenCalled();
  });

  it("registers nothing when Meta refuses the code", async () => {
    const { sut, meta, register } = setup();
    meta.answer("exchangeLogin", new MetaApiError(100, null));
    await expect(
      sut.execute("account-1", "user-1", { ...number, code: "used" }),
    ).rejects.toMatchObject({ code: ErrorCodes.OFFICIAL_TOKEN_INVALID });
    expect(register.execute).not.toHaveBeenCalled();
  });

  it("does nothing while the official API is off", async () => {
    const { sut, meta } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
    await expect(
      sut.execute("account-1", "user-1", { ...number, code: "the-code" }),
    ).rejects.toMatchObject({ code: ErrorCodes.OFFICIAL_DISABLED });
    expect(meta.calls).toEqual([]);
  });
});
