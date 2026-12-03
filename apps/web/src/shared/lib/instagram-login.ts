/**
 * Instagram's own login (Instagram API with Instagram Login), in a window of
 * its own: `instagram.com/oauth/authorize` comes back to the web's callback
 * page, which hands the code to the window that opened it. Instagram's pages
 * may cut `window.opener`, so the code goes through a `BroadcastChannel` of
 * this origin; a `state` of this attempt proves it is the answer to it.
 */
import { INSTAGRAM_LOGIN_CALLBACK_PATH } from "@pingo/shared-types";

const AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize";
const CHANNEL = "pingo:instagram-login";
/** Nobody takes longer than this in Instagram's window. */
const WAIT_MS = 10 * 60 * 1000;

export interface InstagramLoginOptions {
  appId: string;
  scopes: string[];
}

export interface InstagramLoginResult {
  code: string;
  /** The one the login was opened with, which the exchange must repeat. */
  redirectUri: string;
}

interface CallbackMessage {
  type: typeof CHANNEL;
  state: string | null;
  code: string | null;
  error: string | null;
}

const isCallbackMessage = (data: unknown): data is CallbackMessage =>
  typeof data === "object" &&
  data !== null &&
  (data as { type?: unknown }).type === CHANNEL;

export const instagramLoginRedirectUri = (): string =>
  `${window.location.origin}${INSTAGRAM_LOGIN_CALLBACK_PATH}`;

/** Where the window goes. */
export function instagramAuthorizeUrl(
  { appId, scopes }: InstagramLoginOptions,
  state: string,
): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("enable_fb_login", "0");
  url.searchParams.set("force_authentication", "1");
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", instagramLoginRedirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes.join(","));
  url.searchParams.set("state", state);
  return url.toString();
}

/**
 * Opens Instagram's login. Must run in the click itself, or the browser blocks
 * the window. Resolves to null when the person refused, or never came back.
 * `signal` gives up waiting (a new attempt, the modal closed).
 */
export function loginWithInstagram(
  options: InstagramLoginOptions,
  signal?: AbortSignal,
): Promise<InstagramLoginResult | null> {
  const state = crypto.randomUUID();
  const opened = window.open(
    instagramAuthorizeUrl(options, state),
    "pingo-instagram-login",
    "popup,width=520,height=720",
  );
  if (!opened) return Promise.resolve(null);

  return new Promise((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const finish = (result: InstagramLoginResult | null) => {
      channel.close();
      window.removeEventListener("message", onWindowMessage);
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const receive = (data: unknown) => {
      if (!isCallbackMessage(data) || data.state !== state) return;
      finish(
        data.code
          ? { code: data.code, redirectUri: instagramLoginRedirectUri() }
          : null,
      );
    };
    const onWindowMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin) receive(event.data);
    };
    const onAbort = () => finish(null);
    const timer = window.setTimeout(() => finish(null), WAIT_MS);

    channel.onmessage = (event) => receive(event.data);
    window.addEventListener("message", onWindowMessage);
    signal?.addEventListener("abort", onAbort);
  });
}

/**
 * For the callback page: hands what Instagram gave to the window that opened
 * the login. Meta ends the code with `#_`, which is not part of it. Returns
 * whether there was a login to answer.
 */
export function deliverInstagramLogin(location: Location): boolean {
  const params = new URLSearchParams(location.search);
  const state = params.get("state");
  if (!state) return false;
  const message: CallbackMessage = {
    type: CHANNEL,
    state,
    code: params.get("code")?.replace(/#_$/, "") || null,
    error: params.get("error"),
  };
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(message);
  channel.close();
  window.opener?.postMessage(message, window.location.origin);
  return true;
}
