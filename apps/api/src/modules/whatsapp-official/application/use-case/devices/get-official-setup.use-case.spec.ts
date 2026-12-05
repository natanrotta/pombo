import { WEBHOOK_FIELDS } from "@modules/whatsapp-official/domain/value-object/webhook-payload";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { GetOfficialSetupUseCase } from "./get-official-setup.use-case";

const execute = (config: Partial<AppConfig>) =>
  new GetOfficialSetupUseCase(makeOfficialContext(config).config).execute();

describe("GetOfficialSetupUseCase", () => {
  it("says what goes in Meta's console, and never the app secret", () => {
    const setup = execute({});
    expect(setup).toEqual({
      enabled: true,
      callbackUrl: "https://api.test/api/webhooks/whatsapp-official",
      verifyToken: "verify-token",
      fields: WEBHOOK_FIELDS,
      login: null,
    });
    expect(JSON.stringify(setup)).not.toContain("app-secret");
  });

  it("gives what the login with Facebook needs once its configuration is set", () => {
    expect(
      execute({ META_WHATSAPP_SIGNUP_CONFIG_ID: "1473007388268489" }).login,
    ).toEqual({
      appId: "app-1",
      configId: "1473007388268489",
      graphVersion: "v27.0",
      grant: "code",
    });
    // A configuration of user token answers with a token.
    expect(
      execute({
        META_WHATSAPP_SIGNUP_CONFIG_ID: "1473007388268489",
        META_WHATSAPP_SIGNUP_GRANT: "token",
      }).login,
    ).toMatchObject({ grant: "token" });
    expect(
      execute({
        WHATSAPP_OFFICIAL_ENABLED: false,
        META_WHATSAPP_SIGNUP_CONFIG_ID: "1473007388268489",
      }).login,
    ).toBeNull();
  });

  it("the address may end with a slash", () => {
    expect(execute({ API_PUBLIC_URL: "https://api.test/" }).callbackUrl).toBe(
      "https://api.test/api/webhooks/whatsapp-official",
    );
  });

  it("has no token to give when it is turned off, or without one", () => {
    expect(execute({ WHATSAPP_OFFICIAL_ENABLED: false })).toMatchObject({
      enabled: false,
      verifyToken: "",
    });
    expect(execute({ META_WEBHOOK_VERIFY_TOKEN: undefined }).verifyToken).toBe(
      "",
    );
  });
});
