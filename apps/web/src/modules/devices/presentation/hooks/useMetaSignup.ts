import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadFacebookSdk,
  loadedFacebookSdk,
  loginWithFacebook,
  type FacebookGrant,
} from "@/shared/lib/facebook-sdk";
import type {
  CreatedDevice,
  MetaLogin,
} from "@/modules/devices/domain/entities/Device";
import {
  useListSignupInstagramAccounts,
  useSignupInstagramDevice,
} from "@/modules/devices/presentation/hooks/useInstagramDevices";
import {
  useListSignupNumbers,
  useSignupOfficialDevice,
} from "@/modules/devices/presentation/hooks/useOfficialDevices";
import { isInstagramOutcomeUnknown } from "@/modules/devices/presentation/utils/instagramDeviceForm";
import { isOutcomeUnknown } from "@/modules/devices/presentation/utils/officialDeviceForm";

export type MetaSignupKind = "WHATSAPP_OFFICIAL" | "INSTAGRAM";

/** What the login reaches, for the person to pick. */
export interface MetaSignupChoice {
  /** The WABA and the number, or the Instagram account. */
  id: string;
  /** The number, or the @username. */
  title: string;
  /** The verified name, or the Page. */
  detail: string | null;
  /** What the device is called when the form has no name. */
  defaultName: string;
}

/** Why the login did not end in a device, for the screen to say. */
export type MetaSignupProblem =
  /** The SDK could not be loaded (blocked, offline). */
  | "sdkUnavailable"
  /** The login reaches no number / no account. */
  | "nothingFound"
  /** The login gave no token to list with, and no number. */
  | "noSelection";

const NAME_MAX = 100;
const clip = (name: string) => name.trim().slice(0, NAME_MAX);

interface UseMetaSignupOptions {
  kind: MetaSignupKind;
  /** Null: the server has no login configured. */
  login: MetaLogin | null;
  /** The name typed in the form, if any. */
  name: string;
  onCreated: (device: CreatedDevice) => void;
  /** No answer: the device may exist. */
  onOutcomeUnknown: () => void;
}

/**
 * The button "Logar com Facebook / Instagram": Meta's login with the
 * configuration of the channel, then the number or the account it reaches. One
 * thing found is connected at once; several are listed to pick from. The
 * login's token lives only in a ref, until the device is created or the person
 * leaves.
 */
export function useMetaSignup({
  kind,
  login,
  name,
  onCreated,
  onOutcomeUnknown,
}: UseMetaSignupOptions) {
  const [sdkState, setSdkState] = useState<"idle" | "ready" | "failed">("idle");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [choices, setChoices] = useState<MetaSignupChoice[] | null>(null);
  const [problem, setProblem] = useState<MetaSignupProblem | null>(null);
  const grantRef = useRef<FacebookGrant | null>(null);

  const listNumbers = useListSignupNumbers();
  const listAccounts = useListSignupInstagramAccounts();
  const signupOfficial = useSignupOfficialDevice();
  const signupInstagram = useSignupInstagramDevice();

  const appId = login?.appId;
  const version = login?.graphVersion;
  useEffect(() => {
    if (!appId || !version) return;
    let isCurrent = true;
    loadFacebookSdk({ appId, version })
      .then(() => isCurrent && setSdkState("ready"))
      .catch(() => isCurrent && setSdkState("failed"));
    return () => {
      isCurrent = false;
    };
  }, [appId, version]);

  const forget = useCallback(() => {
    grantRef.current = null;
    setChoices(null);
  }, []);

  // Nothing of the login survives the modal.
  useEffect(() => forget, [forget]);

  const create = useCallback(
    async (choice: { id: string; defaultName: string }) => {
      const grant = grantRef.current;
      if (!grant) return;
      const deviceName = clip(name) || clip(choice.defaultName);
      try {
        let device: CreatedDevice;
        if (kind === "WHATSAPP_OFFICIAL") {
          const [businessId = "", phoneId = ""] = choice.id.split(":");
          const number = { name: deviceName, businessId, phoneId };
          device = await signupOfficial.mutateAsync(
            "code" in grant
              ? { ...number, code: grant.code }
              : { ...number, accessToken: grant.accessToken },
          );
        } else {
          if (!("accessToken" in grant)) return;
          device = await signupInstagram.mutateAsync({
            name: deviceName,
            instagramId: choice.id,
            accessToken: grant.accessToken,
          });
        }
        forget();
        onCreated(device);
      } catch (error) {
        const unknown =
          kind === "WHATSAPP_OFFICIAL"
            ? isOutcomeUnknown(error)
            : isInstagramOutcomeUnknown(error);
        if (unknown) onOutcomeUnknown();
        // A code is used once: the person logs in again.
        if ("code" in grant) forget();
      }
    },
    [
      kind,
      name,
      signupOfficial,
      signupInstagram,
      forget,
      onCreated,
      onOutcomeUnknown,
    ],
  );

  const offer = useCallback(
    async (found: MetaSignupChoice[]) => {
      if (found.length === 0) {
        forget();
        setProblem("nothingFound");
      } else if (found.length === 1 && found[0]) {
        await create(found[0]);
      } else {
        setChoices(found);
      }
    },
    [create, forget],
  );

  /** Runs in the click: `FB.login` opens Meta's window only from one. */
  const start = useCallback(async () => {
    if (!login) return;
    const sdk = loadedFacebookSdk();
    if (!sdk) {
      setProblem("sdkUnavailable");
      return;
    }
    setProblem(null);
    setChoices(null);
    setIsLoggingIn(true);
    const pending = loginWithFacebook(sdk, {
      configId: login.configId,
      whatsapp: kind === "WHATSAPP_OFFICIAL",
    });
    try {
      const result = await pending;
      if (!result) return;
      grantRef.current = result.grant;

      if (kind === "WHATSAPP_OFFICIAL" && result.whatsapp) {
        const { businessId, phoneId } = result.whatsapp;
        await create({
          id: `${businessId}:${phoneId}`,
          defaultName: "WhatsApp",
        });
        return;
      }
      if (!("accessToken" in result.grant)) {
        forget();
        setProblem("noSelection");
        return;
      }
      const { accessToken } = result.grant;
      if (kind === "WHATSAPP_OFFICIAL") {
        const numbers = await listNumbers.mutateAsync(accessToken);
        await offer(
          numbers.map((number) => ({
            id: `${number.businessId}:${number.phoneId}`,
            title: number.displayPhoneNumber,
            detail: number.verifiedName,
            defaultName: number.verifiedName ?? number.displayPhoneNumber,
          })),
        );
      } else {
        const accounts = await listAccounts.mutateAsync(accessToken);
        await offer(
          accounts.map((account) => ({
            id: account.instagramId,
            title: account.username
              ? `@${account.username}`
              : account.instagramId,
            detail: account.pageName,
            defaultName: account.username ?? account.pageName ?? "Instagram",
          })),
        );
      }
    } catch {
      // Already toasted by the mutation.
      forget();
    } finally {
      setIsLoggingIn(false);
    }
  }, [login, kind, create, offer, forget, listNumbers, listAccounts]);

  return {
    isAvailable: login !== null,
    isReady: sdkState === "ready",
    isBusy:
      isLoggingIn || signupOfficial.isPending || signupInstagram.isPending,
    problem: sdkState === "failed" ? "sdkUnavailable" : problem,
    choices,
    start,
    choose: (choice: MetaSignupChoice) => void create(choice),
    reset: forget,
  };
}
