import { useTranslation } from "react-i18next";
import { useNotify } from "@/shared/hooks/useNotify";
import {
  useInstagramSetup,
  useUpdateInstagramToken,
} from "@/modules/devices/presentation/hooks/useInstagramDevices";
import { useMetaRelogin } from "@/modules/devices/presentation/hooks/useMetaRelogin";
import {
  useOfficialSetup,
  useUpdateOfficialToken,
} from "@/modules/devices/presentation/hooks/useOfficialDevices";
import type { MetaDevice } from "@/modules/devices/domain/entities/Device";

/**
 * Reconnecting a device of Meta's APIs: a new login with Facebook, with the
 * login of the device's channel, and the token it gives sent once. Meta renews
 * a token's access to data only this way. No token is ever typed, and the
 * current one never reaches the browser.
 */
export function useMetaReconnect(device: MetaDevice) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const isOfficial = device.type === "WHATSAPP_OFFICIAL";
  const official = useUpdateOfficialToken(device.id);
  const instagram = useUpdateInstagramToken(device.id);
  const update = isOfficial ? official : instagram;
  const officialSetup = useOfficialSetup(isOfficial);
  const instagramSetup = useInstagramSetup(!isOfficial);
  const setup = isOfficial ? officialSetup : instagramSetup;
  const relogin = useMetaRelogin({
    login: setup.data?.login ?? null,
    whatsapp: isOfficial,
  });

  /** Why the login cannot open, when it cannot. */
  const problem = relogin.isUnavailable
    ? t("create.signup.problem.sdkUnavailable")
    : setup.isError
      ? t("create.signup.problem.setupFailed")
      : setup.data && !setup.data.login
        ? t(isOfficial ? "create.officialDisabled" : "create.instagramDisabled")
        : null;

  /** Runs in the click: Meta's window only opens from one. */
  const reconnect = async () => {
    const proof = await relogin.start();
    if (!proof) return;
    const options = {
      onSuccess: () => showSuccess(t("credentials.renewed")),
      // It also holds the login.
      onSettled: () => update.reset(),
    };
    if (isOfficial) official.mutate(proof, options);
    // Instagram's configuration is always one of system user's token.
    else if ("code" in proof) instagram.mutate(proof.code, options);
  };

  return {
    reconnect,
    isReady: relogin.isReady,
    isBusy: relogin.isLoggingIn || update.isPending,
    problem,
  };
}
