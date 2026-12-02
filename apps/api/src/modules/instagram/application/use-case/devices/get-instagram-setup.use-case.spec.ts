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
