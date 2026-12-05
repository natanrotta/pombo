import { useCallback, useState } from "react";
import {
  loadedFacebookSdk,
  loginWithFacebook,
} from "@/shared/lib/facebook-sdk";
import type {
  MetaLogin,
  MetaLoginProof,
} from "@/modules/devices/domain/entities/Device";
import { useFacebookSdk } from "@/modules/devices/presentation/hooks/useFacebookSdk";

interface UseMetaReloginOptions {
  /** The login of the device's channel. Null: the server has none. */
  login: MetaLogin | null;
  /** Only a number of the official API opens WhatsApp's embedded signup. */
  whatsapp: boolean;
}

/**
 * A new login with Facebook for a device that is already connected: the way a
 * person gives a new token when Meta stops taking the one it has. Only what
 * the login gave comes out, for the caller to send once.
 */
export function useMetaRelogin({ login, whatsapp }: UseMetaReloginOptions) {
  const { state: sdkState } = useFacebookSdk(login);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isUnavailable, setIsUnavailable] = useState(false);

  /** Runs in the click. Null when the person closed Meta's window, or when the
   *  SDK is not there. */
  const start = useCallback(async (): Promise<MetaLoginProof | null> => {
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
        grant: login.grant,
        whatsapp,
      });
      return result?.proof ?? null;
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
