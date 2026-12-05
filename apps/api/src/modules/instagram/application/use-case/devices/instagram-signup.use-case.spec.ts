import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { SealedSession } from "@shared/util/sealed-session";
import { fakeContentCipher, InMemoryCacheProvider } from "@test/mocks";
import { InstagramSignupUseCase } from "./instagram-signup.use-case";
import { INSTAGRAM_SIGNUP_SESSION } from "./list-signup-instagram-accounts.use-case";
import type { RegisterInstagramDeviceUseCase } from "./register-instagram-device.use-case";

async function setup(config: Partial<AppConfig> = {}) {
  const context = makeInstagramContext(config);
  const cache = new InMemoryCacheProvider();
  const cipher = fakeContentCipher();
  const register = {
    execute: vi
      .fn<RegisterInstagramDeviceUseCase["execute"]>()
      .mockResolvedValue({ id: "device-1", webhookSecret: "secret" }),
  };
  const sut = new InstagramSignupUseCase(
    context.instagram,
    register as unknown as RegisterInstagramDeviceUseCase,
    cache,
    cipher,
  );
  const sessions = new SealedSession(cache, cipher, INSTAGRAM_SIGNUP_SESSION);
  const signupId = await sessions.save("account-1", "system-token");
  const dto = { name: "IG", instagramId: "17841400000000001", signupId };
  return { ...context, sut, register, sessions, dto };
}

describe("InstagramSignupUseCase", () => {
  it("registers the account with the token the listing kept, then forgets it", async () => {
    const { sut, register, sessions, dto } = await setup();
    await expect(sut.execute("account-1", "user-1", dto)).resolves.toEqual({
      id: "device-1",
      webhookSecret: "secret",
    });
    expect(register.execute).toHaveBeenCalledWith("account-1", "user-1", {
      name: "IG",
      instagramId: "17841400000000001",
      token: "system-token",
    });
    await expect(sessions.read("account-1", dto.signupId)).resolves.toBeNull();
  });

  it("says the login expired when nothing is kept, or for another account", async () => {
    const { sut, register, dto } = await setup();
    await expect(sut.execute("account-2", "user-2", dto)).rejects.toMatchObject(
      { code: ErrorCodes.SIGNUP_SESSION_EXPIRED },
    );
    expect(register.execute).not.toHaveBeenCalled();
  });

  it("keeps the login when the registration fails, to pick again", async () => {
    const { sut, register, sessions, dto } = await setup();
    register.execute.mockRejectedValue(new Error("in use"));
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toThrow();
    await expect(sessions.read("account-1", dto.signupId)).resolves.toBe(
      "system-token",
    );
  });

  it("does nothing while Instagram is off", async () => {
    const { sut, register, dto } = await setup({ INSTAGRAM_ENABLED: false });
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { code: ErrorCodes.INSTAGRAM_DISABLED },
    );
    expect(register.execute).not.toHaveBeenCalled();
  });
});
