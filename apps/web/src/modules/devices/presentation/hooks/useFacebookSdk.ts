import { useCallback, useEffect, useState } from "react";
import { loadFacebookSdk } from "@/shared/lib/facebook-sdk";
import type { MetaLogin } from "@/modules/devices/domain/entities/Device";

export type FacebookSdkState = "idle" | "ready" | "failed";

/**
 * Loads the Facebook SDK for the login of Meta's app, ahead of the click:
 * `FB.login` opens Meta's window only from the click itself. `login` is null
 * when the server has no login configured, and then nothing is loaded.
 * `retry` loads it again after a failure (a blocker turned off, back online).
 */
export function useFacebookSdk(login: MetaLogin | null): {
  state: FacebookSdkState;
  retry: () => void;
} {
  const [state, setState] = useState<FacebookSdkState>("idle");
  const [attempt, setAttempt] = useState(0);
  const appId = login?.appId;
  const version = login?.graphVersion;
  useEffect(() => {
    if (!appId || !version) return;
    let isCurrent = true;
    loadFacebookSdk({ appId, version })
      .then(() => isCurrent && setState("ready"))
      .catch(() => isCurrent && setState("failed"));
    return () => {
      isCurrent = false;
    };
  }, [appId, version, attempt]);

  const retry = useCallback(() => {
    setState("idle");
    setAttempt((current) => current + 1);
  }, []);

  return { state, retry };
}
