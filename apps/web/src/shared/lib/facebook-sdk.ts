/**
 * The Facebook SDK for JavaScript, for the login of Meta's app ("Facebook Login
 * for Business") that connects a WhatsApp number or an Instagram account. The
 * only file that reads `window.FB`: the SDK is loaded once, on demand, from
 * Meta's own host.
 */

const SDK_URL = "https://connect.facebook.net/en_US/sdk.js";
const SCRIPT_ID = "facebook-jssdk";
/** Meta's origins that post the events of the embedded signup. */
const FACEBOOK_ORIGIN = /^https:\/\/([\w-]+\.)*facebook\.com$/;

interface FacebookAuthResponse {
  accessToken?: string;
  code?: string;
}

interface FacebookLoginResponse {
  status?: string;
  authResponse?: FacebookAuthResponse | null;
}

interface FacebookSdk {
  init(options: {
    appId: string;
    cookie: boolean;
    xfbml: boolean;
    version: string;
  }): void;
  login(
    callback: (response: FacebookLoginResponse) => void,
    options: Record<string, unknown>,
  ): void;
}

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

export interface FacebookSdkOptions {
  appId: string;
  /** `v27.0`. */
  version: string;
}

/** What the login gave: a code (configuration of a system user's token) or a
 *  user's token. */
export type FacebookGrant = { code: string } | { accessToken: string };

/** What the embedded signup of WhatsApp says the person picked, when it says. */
export interface WhatsAppSignupSession {
  businessId: string;
  phoneId: string;
}

export interface FacebookLoginResult {
  grant: FacebookGrant;
  whatsapp: WhatsAppSignupSession | null;
}

let loading: Promise<FacebookSdk> | null = null;
let initializedWith: string | null = null;

/** Loads the SDK (once) and initializes it for the app. */
export function loadFacebookSdk({
  appId,
  version,
}: FacebookSdkOptions): Promise<FacebookSdk> {
  const key = `${appId}:${version}`;
  loading ??= new Promise<FacebookSdk>((resolve, reject) => {
    if (window.FB) {
      resolve(window.FB);
      return;
    }
    window.fbAsyncInit = () => {
      if (window.FB) resolve(window.FB);
      else reject(new Error("Facebook SDK did not start"));
    };
    if (document.getElementById(SCRIPT_ID)) return;
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = SDK_URL;
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("Facebook SDK could not be loaded"));
    };
    document.body.appendChild(script);
  });
  return loading.then((sdk) => {
    if (initializedWith !== key) {
      sdk.init({ appId, cookie: true, xfbml: false, version });
      initializedWith = key;
    }
    return sdk;
  });
}

/** The SDK, if it is already loaded: `FB.login` must run in the click itself,
 *  or the browser blocks Meta's window. */
export function loadedFacebookSdk(): FacebookSdk | null {
  return initializedWith ? (window.FB ?? null) : null;
}

const asString = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

/** The `WA_EMBEDDED_SIGNUP` message of Meta's window, when the person
 *  finished it. */
function readSignupSession(event: MessageEvent): WhatsAppSignupSession | null {
  if (!FACEBOOK_ORIGIN.test(event.origin)) return null;
  let data: unknown = event.data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (typeof data !== "object" || data === null) return null;
  const message = data as {
    type?: unknown;
    event?: unknown;
    data?: { waba_id?: unknown; phone_number_id?: unknown };
  };
  if (message.type !== "WA_EMBEDDED_SIGNUP") return null;
  if (typeof message.event !== "string" || !message.event.startsWith("FINISH"))
    return null;
  const businessId = asString(message.data?.waba_id);
  const phoneId = asString(message.data?.phone_number_id);
  return businessId && phoneId ? { businessId, phoneId } : null;
}

/**
 * Opens Meta's login with a configuration. Resolves to null when the person
 * closed it. `whatsapp` asks for the embedded signup of WhatsApp, whose window
 * also says which account and number the person picked.
 */
export function loginWithFacebook(
  sdk: FacebookSdk,
  { configId, whatsapp }: { configId: string; whatsapp: boolean },
): Promise<FacebookLoginResult | null> {
  return new Promise((resolve) => {
    let session: WhatsAppSignupSession | null = null;
    const listen = (event: MessageEvent) => {
      session = readSignupSession(event) ?? session;
    };
    if (whatsapp) window.addEventListener("message", listen);

    sdk.login(
      (response) => {
        // The message comes before the login answers, in the same window.
        window.removeEventListener("message", listen);
        const auth = response.authResponse;
        const code = asString(auth?.code);
        const accessToken = asString(auth?.accessToken);
        if (code) resolve({ grant: { code }, whatsapp: session });
        else if (accessToken)
          resolve({ grant: { accessToken }, whatsapp: session });
        else resolve(null);
      },
      {
        config_id: configId,
        ...(whatsapp && {
          extras: { setup: {}, featureType: "", sessionInfoVersion: "3" },
        }),
      },
    );
  });
}

/** For specs: forget the SDK that was loaded. */
export function resetFacebookSdkForTests(): void {
  loading = null;
  initializedWith = null;
}
