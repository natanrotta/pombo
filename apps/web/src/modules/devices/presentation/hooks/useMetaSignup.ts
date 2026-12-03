import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  loadFacebookSdk,
  loadedFacebookSdk,
  loginWithFacebook,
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
  /** What the device is called: it can be renamed later. */
  defaultName: string;
}

/** Why the login did not end in a device, for the screen to say. */
export type MetaSignupProblem =
  /** The SDK could not be loaded (blocked, offline). */
  | "sdkUnavailable"
  /** The login reaches no number / no account. */
  | "nothingFound";

const NAME_MAX = 100;
const clip = (name: string) => name.trim().slice(0, NAME_MAX);

const isExpired = (error: unknown) =>
  error instanceof AppError && error.code === ErrorCodes.SIGNUP_SESSION_EXPIRED;

interface UseMetaSignupOptions {
  kind: MetaSignupKind;
  /** Null: the server has no login configured. */
  login: MetaLogin | null;
  onCreated: (device: CreatedDevice) => void;
  /** No answer: the device may exist. */
  onOutcomeUnknown: () => void;
}

/**
 * The button "Logar com Facebook": Meta's login with the configuration of the
 * channel (system user's token), which answers with a code. When Meta's window
 * said which number, the code connects it; otherwise the API lists what the
 * login reaches and keeps the login under a `signupId`: one thing found is
 * connected at once, several are listed to pick from. No token reaches the
 * browser.
 */
export function useMetaSignup({
  kind,
  login,
  onCreated,
  onOutcomeUnknown,
}: UseMetaSignupOptions) {
  const [sdkState, setSdkState] = useState<"idle" | "ready" | "failed">("idle");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [choices, setChoices] = useState<MetaSignupChoice[] | null>(null);
  const [problem, setProblem] = useState<MetaSignupProblem | null>(null);
  const signupIdRef = useRef<string | null>(null);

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
    signupIdRef.current = null;
    setChoices(null);
  }, []);

  // Nothing of the login survives the modal.
  useEffect(() => forget, [forget]);

  /** Creates the device; `grant` is the code (once) or the kept login. */
  const create = useCallback(
    async (
      choice: { id: string; defaultName: string },
      grant: { code: string } | { signupId: string },
    ) => {
      const name = clip(choice.defaultName);
      try {
        let device: CreatedDevice;
        if (kind === "WHATSAPP_OFFICIAL") {
          const [businessId = "", phoneId = ""] = choice.id.split(":");
          device = await signupOfficial.mutateAsync({
            name,
            businessId,
            phoneId,
            ...grant,
          });
        } else {
          if (!("signupId" in grant)) return;
          device = await signupInstagram.mutateAsync({
            name,
            instagramId: choice.id,
            signupId: grant.signupId,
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
        // A code is used once, and an expired login is gone: log in again.
        if ("code" in grant || isExpired(error)) forget();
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
    async (signupId: string, found: MetaSignupChoice[]) => {
      if (found.length === 0) {
        forget();
        setProblem("nothingFound");
      } else if (found.length === 1 && found[0]) {
        await create(found[0], { signupId });
      } else {
        signupIdRef.current = signupId;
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
    forget();
    setIsLoggingIn(true);
    const pending = loginWithFacebook(sdk, {
      configId: login.configId,
      whatsapp: kind === "WHATSAPP_OFFICIAL",
    });
    try {
      const result = await pending;
      if (!result) return;
      const { code } = result;

      if (kind === "WHATSAPP_OFFICIAL" && result.whatsapp) {
        const { businessId, phoneId } = result.whatsapp;
        await create(
          { id: `${businessId}:${phoneId}`, defaultName: "WhatsApp" },
          { code },
        );
        return;
      }
      if (kind === "WHATSAPP_OFFICIAL") {
        const { signupId, numbers } = await listNumbers.mutateAsync(code);
        await offer(
          signupId,
          numbers.map((number) => ({
            id: `${number.businessId}:${number.phoneId}`,
            title: number.displayPhoneNumber,
            detail: number.verifiedName,
            defaultName: number.verifiedName ?? number.displayPhoneNumber,
          })),
        );
      } else {
        const { signupId, accounts } = await listAccounts.mutateAsync(code);
        await offer(
          signupId,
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

  const choose = (choice: MetaSignupChoice) => {
    const signupId = signupIdRef.current;
    if (signupId) void create(choice, { signupId });
  };

  return {
    isAvailable: login !== null,
    isReady: sdkState === "ready",
    isBusy:
      isLoggingIn || signupOfficial.isPending || signupInstagram.isPending,
    problem: sdkState === "failed" ? "sdkUnavailable" : problem,
    choices,
    start,
    choose,
    reset: forget,
  };
}
