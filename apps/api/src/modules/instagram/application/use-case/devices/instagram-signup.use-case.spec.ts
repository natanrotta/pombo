import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { InstagramSignupUseCase } from "./instagram-signup.use-case";
import type { RegisterInstagramDeviceUseCase } from "./register-instagram-device.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeInstagramContext(config);
  const register = {
    execute: vi
      .fn<RegisterInstagramDeviceUseCase["execute"]>()
      .mockResolvedValue({ id: "device-1", webhookSecret: "secret" }),
  };
  const sut = new InstagramSignupUseCase(
    context.graph,
    context.instagram,
    register as unknown as RegisterInstagramDeviceUseCase,
  );
  return { ...context, sut, register };
}

const dto = {
  name: "IG",
  instagramId: "17841400000000001",
  accessToken: "short-lived",
};

describe("InstagramSignupUseCase", () => {
  it("registers the account with a token that lasts", async () => {
    const { sut, graph, register } = setup();
    await expect(sut.execute("account-1", "user-1", dto)).resolves.toEqual({
      id: "device-1",
      webhookSecret: "secret",
    });
    expect(graph.exchangeLogin).toHaveBeenCalledWith("short-lived");
    expect(register.execute).toHaveBeenCalledWith("account-1", "user-1", {
      name: "IG",
      instagramId: "17841400000000001",
      token: "long-lived-token-0123456789",
    });
  });

  it("registers nothing when Meta refuses the login", async () => {
    const { sut, graph, register } = setup();
    graph.exchangeLogin.mockRejectedValue(
      new InstagramApiError(190, null, null),
    );
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { code: ErrorCodes.INSTAGRAM_TOKEN_INVALID },
    );
    expect(register.execute).not.toHaveBeenCalled();
  });

  it("does nothing while Instagram is off", async () => {
    const { sut, graph } = setup({ INSTAGRAM_ENABLED: false });
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { code: ErrorCodes.INSTAGRAM_DISABLED },
    );
    expect(graph.exchangeLogin).not.toHaveBeenCalled();
  });
});
