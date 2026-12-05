import { mockAppConfig } from "@test/mocks";
import { GetInstagramSetupUseCase } from "./get-instagram-setup.use-case";

describe("GetInstagramSetupUseCase", () => {
  it("gives what to paste in Meta's console", () => {
    const sut = new GetInstagramSetupUseCase(
      mockAppConfig({
        INSTAGRAM_ENABLED: true,
        API_PUBLIC_URL: "https://api.example.com/",
        META_WEBHOOK_VERIFY_TOKEN: "verify-token",
      }),
    );
    expect(sut.execute()).toEqual({
      enabled: true,
      callbackUrl: "https://api.example.com/api/webhooks/instagram",
      verifyToken: "verify-token",
      fields: expect.arrayContaining([
        "messages",
        "comments",
        "live_comments",
        "mentions",
      ]),
      login: null,
    });
  });

  it("gives what the login with Facebook needs once its configuration is set", () => {
    const sut = new GetInstagramSetupUseCase(
      mockAppConfig({
        INSTAGRAM_ENABLED: true,
        META_APP_ID: "123",
        META_INSTAGRAM_SIGNUP_CONFIG_ID: "1949862066422674",
      }),
    );
    expect(sut.execute().login).toEqual({
      appId: "123",
      configId: "1949862066422674",
      graphVersion: "v27.0",
      grant: "code",
    });
  });

  it("never shows the verify token while Instagram is off", () => {
    const sut = new GetInstagramSetupUseCase(
      mockAppConfig({
        INSTAGRAM_ENABLED: false,
        META_WEBHOOK_VERIFY_TOKEN: "verify-token",
      }),
    );
    expect(sut.execute()).toMatchObject({ enabled: false, verifyToken: "" });
  });
});
