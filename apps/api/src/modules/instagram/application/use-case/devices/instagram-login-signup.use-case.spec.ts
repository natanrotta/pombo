import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { InstagramLoginSignupUseCase } from "./instagram-login-signup.use-case";
import type { RegisterInstagramDeviceUseCase } from "./register-instagram-device.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeInstagramContext({
    INSTAGRAM_APP_ID: "999",
    INSTAGRAM_APP_SECRET: "instagram-secret",
    ...config,
  });
  const register = {
    execute: vi
      .fn<RegisterInstagramDeviceUseCase["execute"]>()
      .mockResolvedValue({ id: "device-1", webhookSecret: "secret" }),
  };
  const sut = new InstagramLoginSignupUseCase(
    context.graph,
    context.instagram,
    context.config,
    register as unknown as RegisterInstagramDeviceUseCase,
  );
  return { ...context, sut, register };
}

const dto = {
  name: "",
  code: "AQBx-the-code",
  redirectUri: "https://pingo.test/oauth/instagram",
};

describe("InstagramLoginSignupUseCase", () => {
  it("registers the account of the login, named after it", async () => {
    const { sut, graph, register } = setup();
    await expect(sut.execute("account-1", "user-1", dto)).resolves.toEqual({
      id: "device-1",
      webhookSecret: "secret",
    });
    expect(graph.exchangeInstagramLogin).toHaveBeenCalledWith(
      "AQBx-the-code",
      "https://pingo.test/oauth/instagram",
    );
    expect(register.execute).toHaveBeenCalledWith("account-1", "user-1", {
      name: "loja.semfacebook",
      instagramId: "17841400000000002",
      token: "ig-long-lived-token-0123456789",
    });
  });

  it("keeps the typed name", async () => {
    const { sut, register } = setup();
    await sut.execute("account-1", "user-1", { ...dto, name: "Direct" });
    expect(register.execute).toHaveBeenCalledWith(
      "account-1",
      "user-1",
      expect.objectContaining({ name: "Direct" }),
    );
  });

  it("registers nothing when Meta refuses the code", async () => {
    const { sut, graph, register } = setup();
    graph.exchangeInstagramLogin.mockRejectedValue(
      new InstagramApiError(100, null, null),
    );
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { code: ErrorCodes.INSTAGRAM_TOKEN_INVALID },
    );
    expect(register.execute).not.toHaveBeenCalled();
  });

  it("does nothing without the Instagram app", async () => {
    const { sut, graph } = setup({ INSTAGRAM_APP_SECRET: undefined });
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { code: ErrorCodes.INSTAGRAM_DISABLED },
    );
    expect(graph.exchangeInstagramLogin).not.toHaveBeenCalled();
  });
});
