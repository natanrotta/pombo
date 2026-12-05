import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadFacebookSdk,
  loadedFacebookSdk,
  loginWithFacebook,
  resetFacebookSdkForTests,
} from "./facebook-sdk";

type LoginCallback = (response: unknown) => void;

function fakeSdk(answer: (options: Record<string, unknown>) => unknown) {
  return {
    init: vi.fn(),
    login: vi.fn((callback: LoginCallback, options: Record<string, unknown>) =>
      callback(answer(options)),
    ),
  };
}

const post = (origin: string, data: unknown) =>
  window.dispatchEvent(new MessageEvent("message", { origin, data }));

afterEach(() => {
  resetFacebookSdkForTests();
  delete window.FB;
  document.getElementById("facebook-jssdk")?.remove();
});

describe("loadFacebookSdk", () => {
  it("adds Meta's script once and initializes the app", async () => {
    const sdk = fakeSdk(() => ({}));
    const loading = loadFacebookSdk({ appId: "123", version: "v27.0" });
    void loadFacebookSdk({ appId: "123", version: "v27.0" });
    const scripts = document.querySelectorAll("#facebook-jssdk");
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toHaveAttribute(
      "src",
      "https://connect.facebook.net/en_US/sdk.js",
    );
    expect(loadedFacebookSdk()).toBeNull();

    window.FB = sdk;
    window.fbAsyncInit?.();
    await loading;
    expect(sdk.init).toHaveBeenCalledWith({
      appId: "123",
      cookie: true,
      xfbml: false,
      version: "v27.0",
    });
    expect(loadedFacebookSdk()).toBe(sdk);
  });
});

describe("loginWithFacebook", () => {
  it("gives the login's code and the number the embedded signup picked", async () => {
    const sdk = fakeSdk(() => {
      post("https://www.facebook.com", {
        type: "WA_EMBEDDED_SIGNUP",
        event: "FINISH",
        data: { waba_id: "100", phone_number_id: "200" },
      });
      return { authResponse: { code: "the-code" } };
    });
    await expect(
      loginWithFacebook(sdk, {
        configId: "456",
        grant: "code",
        whatsapp: true,
      }),
    ).resolves.toEqual({
      proof: { code: "the-code" },
      whatsapp: { businessId: "100", phoneId: "200" },
    });
    // A system user's configuration answers only with a code.
    expect(sdk.login.mock.calls[0]?.[1]).toMatchObject({
      config_id: "456",
      response_type: "code",
      override_default_response_type: true,
      extras: { setup: {} },
    });
  });

  it("ignores the messages of another origin", async () => {
    const sdk = fakeSdk(() => {
      post("https://evil.example", {
        type: "WA_EMBEDDED_SIGNUP",
        event: "FINISH",
        data: { waba_id: "1", phone_number_id: "2" },
      });
      return { authResponse: { code: "the-code" } };
    });
    await expect(
      loginWithFacebook(sdk, {
        configId: "456",
        grant: "code",
        whatsapp: true,
      }),
    ).resolves.toEqual({
      proof: { code: "the-code" },
      whatsapp: null,
    });
  });

  it("asks nothing of WhatsApp for Instagram, and is null when closed", async () => {
    const sdk = fakeSdk(() => ({ status: "unknown", authResponse: null }));
    await expect(
      loginWithFacebook(sdk, {
        configId: "789",
        grant: "code",
        whatsapp: false,
      }),
    ).resolves.toBeNull();
    expect(sdk.login.mock.calls[0]?.[1]).toEqual({
      config_id: "789",
      response_type: "code",
      override_default_response_type: true,
    });
  });

  it("takes no token in place of the code", async () => {
    const sdk = fakeSdk(() => ({
      authResponse: { accessToken: "user-token" },
    }));
    await expect(
      loginWithFacebook(sdk, {
        configId: "789",
        grant: "code",
        whatsapp: false,
      }),
    ).resolves.toBeNull();
  });

  it("asks for a token, with no code flow, of a configuration of user token", async () => {
    const sdk = fakeSdk(() => ({
      authResponse: { accessToken: "user-token" },
    }));
    await expect(
      loginWithFacebook(sdk, {
        configId: "456",
        grant: "token",
        whatsapp: true,
      }),
    ).resolves.toEqual({
      proof: { accessToken: "user-token" },
      whatsapp: null,
    });
    const options = sdk.login.mock.calls[0]?.[1];
    expect(options).toMatchObject({ config_id: "456", extras: { setup: {} } });
    expect(options).not.toHaveProperty("response_type");
    expect(options).not.toHaveProperty("override_default_response_type");
  });

  it("takes no code in place of the token", async () => {
    const sdk = fakeSdk(() => ({ authResponse: { code: "the-code" } }));
    await expect(
      loginWithFacebook(sdk, {
        configId: "456",
        grant: "token",
        whatsapp: true,
      }),
    ).resolves.toBeNull();
  });

  it("is null, and stops listening, when the SDK refuses to open the window", async () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const sdk = {
      init: vi.fn(),
      login: vi.fn(() => {
        throw new Error("blocked");
      }),
    };
    await expect(
      loginWithFacebook(sdk, {
        configId: "456",
        grant: "code",
        whatsapp: true,
      }),
    ).resolves.toBeNull();
    expect(remove).toHaveBeenCalledWith("message", expect.any(Function));
    remove.mockRestore();
  });
});
