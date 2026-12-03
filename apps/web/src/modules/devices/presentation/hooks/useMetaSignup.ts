import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadedFacebookSdk,
  loginWithFacebook,
} from "@/shared/lib/facebook-sdk";
import type {
  CreatedDevice,
  MetaLogin,
} from "@/modules/devices/domain/entities/Device";
import { useFacebookSdk } from "@/modules/devices/presentation/hooks/useFacebookSdk";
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
  | "nothingFound";

const NAME_MAX = 100;
/** The device is named after what was connected; it can be renamed later. */
const clip = (name: string) => name.trim().slice(0, NAME_MAX);

interface UseMetaSignupOptions {
  kind: MetaSignupKind;
  /** Null: the server has no login configured. */
  login: MetaLogin | null;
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
  onCreated,
  onOutcomeUnknown,
}: UseMetaSignupOptions) {
  const sdkState = useFacebookSdk(login);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [choices, setChoices] = useState<MetaSignupChoice[] | null>(null);
  const [problem, setProblem] = useState<MetaSignupProblem | null>(null);
  const tokenRef = useRef<string | null>(null);

  const listNumbers = useListSignupNumbers();
  const listAccounts = useListSignupInstagramAccounts();
  const signupOfficial = useSignupOfficialDevice();
  const signupInstagram = useSignupInstagramDevice();

  const forget = useCallback(() => {
    tokenRef.current = null;
    setChoices(null);
  }, []);

  // Nothing of the login survives the modal.
  useEffect(() => forget, [forget]);

  const create = useCallback(
    async (choice: { id: string; defaultName: string }) => {
      const accessToken = tokenRef.current;
      if (!accessToken) return;
      const deviceName = clip(choice.defaultName);
      try {
        let device: CreatedDevice;
        if (kind === "WHATSAPP_OFFICIAL") {
          const [businessId = "", phoneId = ""] = choice.id.split(":");
          device = await signupOfficial.mutateAsync({
            name: deviceName,
            businessId,
            phoneId,
            accessToken,
          });
        } else {
          device = await signupInstagram.mutateAsync({
            name: deviceName,
            instagramId: choice.id,
            accessToken,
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
      }
    },
    [
      kind,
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
      const { accessToken } = result;
      tokenRef.current = accessToken;

      if (kind === "WHATSAPP_OFFICIAL" && result.whatsapp) {
        const { businessId, phoneId } = result.whatsapp;
        await create({
          id: `${businessId}:${phoneId}`,
          defaultName: "WhatsApp",
        });
        return;
      }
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
