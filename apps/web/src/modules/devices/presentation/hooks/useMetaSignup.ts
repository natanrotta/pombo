import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadedFacebookSdk,
  loginWithFacebook,
} from "@/shared/lib/facebook-sdk";
import { AppError } from "@/core/errors/AppError";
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
  | { kind: "sdkUnavailable" }
  /** The login reaches no number / no account. */
  | { kind: "nothingFound" }
  /** A refusal, in the server's own (translated) words when it gave any. */
  | { kind: "failed"; message: string | null };

/** What the modal shows of the login: one of these at a time. */
export type MetaSignupState =
  | { step: "intro" }
  /** `login`: Meta's window is open. `listing`: asking what the login
   *  reaches. `creating`: the answer has the one-time secret. */
  | { step: "waiting"; phase: "login" | "listing" | "creating" }
  | { step: "choose"; choices: MetaSignupChoice[] }
  | { step: "problem"; problem: MetaSignupProblem };

const INTRO: MetaSignupState = { step: "intro" };
const SDK_UNAVAILABLE: MetaSignupState = {
  step: "problem",
  problem: { kind: "sdkUnavailable" },
};

const NAME_MAX = 100;
/** The device is named after what was connected; it can be renamed later. */
const clip = (name: string) => name.trim().slice(0, NAME_MAX);

const failure = (error: unknown): MetaSignupProblem => ({
  kind: "failed",
  message: error instanceof AppError ? error.message : null,
});

interface UseMetaSignupOptions {
  /** Null while no channel of Meta is being connected. */
  kind: MetaSignupKind | null;
  /** Null: the server has no login configured. */
  login: MetaLogin | null;
  onCreated: (device: CreatedDevice) => void;
  /** No answer: the device may exist. */
  onOutcomeUnknown: () => void;
}

/**
 * The login with Facebook of a new device, as the steps the modal shows: the
 * button, the wait (Meta's window, then the API), the numbers or accounts to
 * pick from when the login reaches several, or what went wrong. One thing
 * found is connected at once. A failure is told in its own step, never in a
 * toast. The login's token lives only in a ref, until the device is created or
 * the person leaves.
 */
export function useMetaSignup({
  kind,
  login,
  onCreated,
  onOutcomeUnknown,
}: UseMetaSignupOptions) {
  const sdk = useFacebookSdk(login);
  const [state, setState] = useState<MetaSignupState>(INTRO);
  const tokenRef = useRef<string | null>(null);
  /** Each login is a run: one that the person left changes nothing. */
  const runRef = useRef(0);

  const { mutateAsync: listNumbers } = useListSignupNumbers();
  const { mutateAsync: listAccounts } = useListSignupInstagramAccounts();
  const { mutateAsync: signupOfficial } = useSignupOfficialDevice();
  const { mutateAsync: signupInstagram } = useSignupInstagramDevice();

  const forget = useCallback(() => {
    runRef.current += 1;
    tokenRef.current = null;
  }, []);

  // Nothing of the login survives the modal.
  useEffect(() => forget, [forget]);

  /** Back to the button, with nothing of the login kept. */
  const reset = useCallback(() => {
    forget();
    setState(INTRO);
  }, [forget]);

  const fail = useCallback((problem: MetaSignupProblem) => {
    tokenRef.current = null;
    setState({ step: "problem", problem });
  }, []);

  const create = useCallback(
    async (choice: Pick<MetaSignupChoice, "id" | "defaultName">) => {
      const accessToken = tokenRef.current;
      if (!accessToken || !kind) return;
      const name = clip(choice.defaultName);
      setState({ step: "waiting", phase: "creating" });
      try {
        let device: CreatedDevice;
        if (kind === "WHATSAPP_OFFICIAL") {
          const [businessId = "", phoneId = ""] = choice.id.split(":");
          device = await signupOfficial({
            name,
            businessId,
            phoneId,
            accessToken,
          });
        } else {
          device = await signupInstagram({
            name,
            instagramId: choice.id,
            accessToken,
          });
        }
        reset();
        onCreated(device);
      } catch (error) {
        const isUnknown =
          kind === "WHATSAPP_OFFICIAL"
            ? isOutcomeUnknown(error)
            : isInstagramOutcomeUnknown(error);
        if (isUnknown) {
          reset();
          onOutcomeUnknown();
        } else {
          fail(failure(error));
        }
      }
    },
    [
      kind,
      signupOfficial,
      signupInstagram,
      reset,
      fail,
      onCreated,
      onOutcomeUnknown,
    ],
  );

  /** Runs in the click: `FB.login` opens Meta's window only from one. */
  const start = useCallback(async () => {
    if (!login || !kind) return;
    const loaded = loadedFacebookSdk();
    if (!loaded) {
      fail({ kind: "sdkUnavailable" });
      return;
    }
    runRef.current += 1;
    const run = runRef.current;
    const wasLeft = () => run !== runRef.current;
    setState({ step: "waiting", phase: "login" });
    try {
      const result = await loginWithFacebook(loaded, {
        configId: login.configId,
        whatsapp: kind === "WHATSAPP_OFFICIAL",
      });
      if (wasLeft()) return;
      if (!result) {
        setState(INTRO);
        return;
      }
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

      setState({ step: "waiting", phase: "listing" });
      const found: MetaSignupChoice[] =
        kind === "WHATSAPP_OFFICIAL"
          ? (await listNumbers(accessToken)).map((number) => ({
              id: `${number.businessId}:${number.phoneId}`,
              title: number.displayPhoneNumber,
              detail: number.verifiedName,
              defaultName: number.verifiedName ?? number.displayPhoneNumber,
            }))
          : (await listAccounts(accessToken)).map((account) => ({
              id: account.instagramId,
              title: account.username
                ? `@${account.username}`
                : account.instagramId,
              detail: account.pageName,
              defaultName: account.username ?? account.pageName ?? "Instagram",
            }));
      if (wasLeft()) return;

      const [only] = found;
      if (!only) fail({ kind: "nothingFound" });
      else if (found.length === 1) await create(only);
      else setState({ step: "choose", choices: found });
    } catch (error) {
      if (!wasLeft()) fail(failure(error));
    }
  }, [login, kind, create, fail, listNumbers, listAccounts]);

  const choose = useCallback(
    (choice: MetaSignupChoice) => void create(choice),
    [create],
  );

  const { state: sdkState, retry: reloadSdk } = sdk;
  /** "Tentar de novo": back to the button, loading the SDK again if it is
   *  what failed. */
  const retry = useCallback(() => {
    if (sdkState === "failed") reloadSdk();
    reset();
  }, [sdkState, reloadSdk, reset]);

  return {
    /** An SDK that did not load is a problem before any click. */
    state:
      state.step === "intro" && sdkState === "failed" ? SDK_UNAVAILABLE : state,
    isReady: sdkState === "ready",
    /** The answer that is coming has the secret: nothing may close the modal. */
    isLocked: state.step === "waiting" && state.phase === "creating",
    start,
    choose,
    retry,
    reset,
  };
}
