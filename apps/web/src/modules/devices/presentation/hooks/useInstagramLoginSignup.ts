import { useCallback, useEffect, useRef, useState } from "react";
import { loginWithInstagram } from "@/shared/lib/instagram-login";
import type {
  CreatedDevice,
  InstagramLogin,
} from "@/modules/devices/domain/entities/Device";
import { useSignupInstagramLoginDevice } from "@/modules/devices/presentation/hooks/useInstagramDevices";
import { isInstagramOutcomeUnknown } from "@/modules/devices/presentation/utils/instagramDeviceForm";

interface UseInstagramLoginSignupOptions {
  login: InstagramLogin;
  onCreated: (device: CreatedDevice) => void;
  onOutcomeUnknown: () => void;
}

/**
 * The button "Logar com Instagram": Instagram's own login, for an account with
 * no Facebook Page. Its window hands back a code, which the API exchanges and
 * registers: one login is one account, so there is nothing to pick.
 */
export function useInstagramLoginSignup({
  login,
  onCreated,
  onOutcomeUnknown,
}: UseInstagramLoginSignupOptions) {
  const signup = useSignupInstagramLoginDevice();
  const [isWaiting, setIsWaiting] = useState(false);
  const [wasRefused, setWasRefused] = useState(false);
  const attemptRef = useRef<AbortController | null>(null);

  // A window still open stops counting when the modal goes.
  useEffect(() => () => attemptRef.current?.abort(), []);

  /** Runs in the click: the browser opens the window only from one. */
  const start = useCallback(async () => {
    attemptRef.current?.abort();
    const attempt = new AbortController();
    attemptRef.current = attempt;
    setWasRefused(false);
    setIsWaiting(true);
    const result = await loginWithInstagram(login, attempt.signal);
    if (attempt.signal.aborted) return;
    setIsWaiting(false);
    if (!result) {
      setWasRefused(true);
      return;
    }
    try {
      onCreated(
        await signup.mutateAsync({
          // Empty: the API names it after the account's @username.
          name: "",
          code: result.code,
          redirectUri: result.redirectUri,
        }),
      );
    } catch (error) {
      // Already toasted by the mutation, unless nobody knows the outcome.
      if (isInstagramOutcomeUnknown(error)) onOutcomeUnknown();
    }
  }, [login, signup, onCreated, onOutcomeUnknown]);

  return {
    start,
    /** Instagram's window is open. */
    isWaiting,
    isBusy: signup.isPending,
    /** The window gave no code: refused, blocked, or never came back. */
    wasRefused,
  };
}
