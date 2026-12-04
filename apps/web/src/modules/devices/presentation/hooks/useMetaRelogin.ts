import { useCallback, useState } from "react";
import {
  loadedFacebookSdk,
  loginWithFacebook,
} from "@/shared/lib/facebook-sdk";
import type { MetaLogin } from "@/modules/devices/domain/entities/Device";
import { useFacebookSdk } from "@/modules/devices/presentation/hooks/useFacebookSdk";

interface UseMetaReloginOptions {
  /** The login of the device's channel. Null: the server has none. */
  login: MetaLogin | null;
  /** Only a number of the official API opens WhatsApp's embedded signup. */
  whatsapp: boolean;
}

/**
 * A new login with Facebook for a device that is already connected: its token
 * lasts 60 days, and this is the only way a person gives a new one. Only the
 * user's token of the login comes out, for the caller to send and forget.
 */
export function useMetaRelogin({ login, whatsapp }: UseMetaReloginOptions) {
  const { state: sdkState } = useFacebookSdk(login);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isUnavailable, setIsUnavailable] = useState(false);

  /** Runs in the click. Null when the person closed Meta's window, or when the
   *  SDK is not there. */
  const start = useCallback(async (): Promise<string | null> => {
    const sdk = login && loadedFacebookSdk();
    if (!login || !sdk) {
      setIsUnavailable(true);
      return null;
    }
    setIsUnavailable(false);
    setIsLoggingIn(true);
    try {
      const result = await loginWithFacebook(sdk, {
        configId: login.configId,
        whatsapp,
      });
      return result?.accessToken ?? null;
    } finally {
      setIsLoggingIn(false);
    }
  }, [login, whatsapp]);

  return {
    isReady: sdkState === "ready",
    isLoggingIn,
    /** The SDK could not be loaded (blocked, offline). */
    isUnavailable: isUnavailable || sdkState === "failed",
    start,
  };
}
