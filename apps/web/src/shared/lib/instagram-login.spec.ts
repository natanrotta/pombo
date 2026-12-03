import { afterEach, describe, expect, it, vi } from "vitest";
import { INSTAGRAM_LOGIN_CALLBACK_PATH } from "@pingo/shared-types";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import {
  deliverInstagramLogin,
  instagramAuthorizeUrl,
  loginWithInstagram,
} from "./instagram-login";

const OPTIONS = {
  appId: "999",
  scopes: ["instagram_business_basic", "instagram_business_manage_messages"],
};

const callbackAt = (search: string) => ({ search }) as unknown as Location;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Instagram's login", () => {
  it("comes back to the route the web has for it", () => {
    expect(ROUTE_PATHS.instagramLoginCallback).toBe(
      INSTAGRAM_LOGIN_CALLBACK_PATH,
    );
  });

  it("opens instagram.com with the app, the callback and the state", () => {
    const url = new URL(instagramAuthorizeUrl(OPTIONS, "the-state"));
    expect(url.origin + url.pathname).toBe(
      "https://www.instagram.com/oauth/authorize",
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "999",
      redirect_uri: `${window.location.origin}/oauth/instagram`,
      response_type: "code",
      scope: "instagram_business_basic,instagram_business_manage_messages",
      state: "the-state",
    });
  });

  it("takes the code the callback page hands back, without the #_", async () => {
    let state = "";
    vi.spyOn(window, "open").mockImplementation((url) => {
      state = new URL(String(url)).searchParams.get("state") ?? "";
      return {} as Window;
    });
    const result = loginWithInstagram(OPTIONS);
    // Another login's answer is not this one's.
    deliverInstagramLogin(callbackAt("?code=other&state=not-this"));
    deliverInstagramLogin(callbackAt(`?code=the-code%23_&state=${state}`));
    await expect(result).resolves.toEqual({
      code: "the-code",
      redirectUri: `${window.location.origin}/oauth/instagram`,
    });
  });

  it("is null when the person refused, or the window was blocked", async () => {
    let state = "";
    vi.spyOn(window, "open").mockImplementation((url) => {
      state = new URL(String(url)).searchParams.get("state") ?? "";
      return {} as Window;
    });
    const refused = loginWithInstagram(OPTIONS);
    deliverInstagramLogin(callbackAt(`?error=access_denied&state=${state}`));
    await expect(refused).resolves.toBeNull();

    vi.spyOn(window, "open").mockReturnValue(null);
    await expect(loginWithInstagram(OPTIONS)).resolves.toBeNull();
  });

  it("stops waiting when asked", async () => {
    vi.spyOn(window, "open").mockReturnValue({} as Window);
    const attempt = new AbortController();
    const result = loginWithInstagram(OPTIONS, attempt.signal);
    attempt.abort();
    await expect(result).resolves.toBeNull();
  });

  it("the callback page says when there is no login to answer", () => {
    expect(deliverInstagramLogin(callbackAt("?code=x"))).toBe(false);
  });
});
