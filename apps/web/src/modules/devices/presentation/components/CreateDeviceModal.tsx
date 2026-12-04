import { useCallback, useEffect, useRef } from "react";
import { Button, Flex, Skeleton, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { HISTORY_SYNC_DAYS } from "@pingo/shared-types";
import { AppModal } from "@/shared/components/ui/AppModal";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { Notice } from "@/shared/components/ui/Notice";
import { CheckboxField } from "@/shared/components/forms/CheckboxField";
import { FormField } from "@/shared/components/forms/FormField";
import { useNotify } from "@/shared/hooks/useNotify";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { DeviceTypeOptions } from "@/modules/devices/presentation/components/DeviceTypeOptions";
import { MetaNextSteps } from "@/modules/devices/presentation/components/MetaSignupGuide";
import { MetaSignupSection } from "@/modules/devices/presentation/components/MetaSignupSection";
import { QrPairingStep } from "@/modules/devices/presentation/components/QrPairingStep";
import { WebhookSecretReveal } from "@/modules/devices/presentation/components/WebhookSecretReveal";
import { useCreateDeviceFlow } from "@/modules/devices/presentation/hooks/useCreateDeviceFlow";
import { useInstagramSetup } from "@/modules/devices/presentation/hooks/useInstagramDevices";
import { useMetaSignup } from "@/modules/devices/presentation/hooks/useMetaSignup";
import { useOfficialSetup } from "@/modules/devices/presentation/hooks/useOfficialDevices";
import { useQrPairing } from "@/modules/devices/presentation/hooks/useQrPairing";

interface ChannelSetup {
  enabled: boolean;
  login: unknown;
}

/** Whether this server can connect it: the channel is on and it has a login
 *  of Meta. If the check fails, the next step says so and offers a retry. */
const isEnabled = ({
  data,
  isError,
}: {
  data?: ChannelSetup;
  isError: boolean;
}): boolean | undefined =>
  data ? data.enabled && Boolean(data.login) : isError || undefined;

interface CreateDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Novo dispositivo, in steps: (1) the channel → (2) a QR number's name, or the
 * login of Meta's channels, itself in steps that show one at a time (what it
 * asks for and Meta's button, the wait, the numbers or accounts to pick from,
 * what went wrong: `useMetaSignup`) → (3) for a QR number, the code to read,
 * which turns into "connected" by itself (polled every 3 s, `useQrPairing`);
 * for Meta's channels, what is left to do. The one-time webhook secret shows
 * in that last step: the modal never fetches it again.
 */
export function CreateDeviceModal({ isOpen, onClose }: CreateDeviceModalProps) {
  const { t } = useTranslation("devices");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const { showSuccess } = useNotify();
  const setupQuery = useOfficialSetup(isOpen);
  const instagramSetupQuery = useInstagramSetup(isOpen);
  const flow = useCreateDeviceFlow();
  const { type, created, close, goBack, nameForm } = flow;

  const metaKind = type && type !== "WHATSAPP" ? type : null;
  const metaSetup = metaKind === "INSTAGRAM" ? instagramSetupQuery : setupQuery;
  const signup = useMetaSignup({
    kind: metaKind,
    login: (metaKind && metaSetup.data?.login) || null,
    onCreated: flow.succeed,
    onOutcomeUnknown: flow.markMayExist,
  });
  const { reset: resetSignup } = signup;

  const isPairing = isOpen && created !== null && type === "WHATSAPP";
  const pairing = useQrPairing(created?.id ?? "", isPairing);

  // The toast once per new number, however long the modal stays open after.
  const toastedRef = useRef(false);
  useEffect(() => {
    if (!isPairing) {
      toastedRef.current = false;
      return;
    }
    if (pairing.state !== "connected" || toastedRef.current) return;
    toastedRef.current = true;
    showSuccess(t("qr.connected"));
  }, [isPairing, pairing.state, showSuccess, t]);

  const handleClose = useCallback(() => {
    resetSignup();
    close();
    onClose();
  }, [resetSignup, close, onClose]);

  /** Back to the channels. */
  const handleBack = useCallback(() => {
    resetSignup();
    goBack();
  }, [resetSignup, goBack]);

  const handleGoToDevice = useCallback(() => {
    if (!created) return;
    const path = ROUTE_PATHS.deviceDetail.replace(":id", created.id);
    handleClose();
    navigate(path);
  }, [created, handleClose, navigate]);

  if (created && type === "WHATSAPP") {
    const isConnected = pairing.state === "connected";
    return (
      <AppModal
        isOpen={isOpen}
        onClose={handleClose}
        title={t(isConnected ? "qr.pair.connectedTitle" : "qr.pair.title")}
        titleIcon={<DeviceTypeIcon type="WHATSAPP" />}
        // The secret shows only here: a stray click must not lose it.
        isDismissible={false}
        primaryActionLabel={t(
          isConnected ? "secret.goToDevice" : "qr.pair.scanned",
        )}
        onPrimaryAction={isConnected ? handleGoToDevice : pairing.checkNow}
        isPrimaryDisabled={!isConnected && pairing.state !== "waiting"}
        onCancelAction={handleClose}
        cancelActionLabel={
          isConnected ? tc("actions.close") : t("qr.pair.later")
        }
        scrollBehavior="inside"
      >
        <QrPairingStep
          state={pairing.state}
          qrDataUrl={pairing.qrDataUrl}
          secret={created.webhookSecret}
          onRetry={pairing.retry}
        />
      </AppModal>
    );
  }

  if (created) {
    return (
      <AppModal
        isOpen={isOpen}
        onClose={handleClose}
        title={t("secret.title")}
        titleIcon={type ? <DeviceTypeIcon type={type} /> : undefined}
        isDismissible={false}
        cancelActionLabel={tc("actions.close")}
        primaryActionLabel={t("secret.goToDevice")}
        onPrimaryAction={handleGoToDevice}
        scrollBehavior="inside"
      >
        <Stack gap={6}>
          <WebhookSecretReveal secret={created.webhookSecret} />
          {type && type !== "WHATSAPP" && <MetaNextSteps kind={type} />}
        </Stack>
      </AppModal>
    );
  }

  if (!type) {
    return (
      <AppModal
        isOpen={isOpen}
        onClose={handleClose}
        title={t("create.title")}
        hideFooter
        scrollBehavior="inside"
      >
        <DeviceTypeOptions
          enabled={{
            WHATSAPP_OFFICIAL: isEnabled(setupQuery),
            INSTAGRAM: isEnabled(instagramSetupQuery),
          }}
          onSelect={flow.chooseType}
        />
      </AppModal>
    );
  }

  if (type !== "WHATSAPP") {
    const setup = metaSetup;
    const { step } = signup.state;
    return (
      <AppModal
        isOpen={isOpen}
        onClose={handleClose}
        title={t(`create.stepTitle.${type}`)}
        titleIcon={<DeviceTypeIcon type={type} />}
        // From the button, back to the channels; from any later step, back
        // to the button, with nothing of the login kept.
        onCancelAction={step === "intro" ? handleBack : resetSignup}
        cancelActionLabel={tc("actions.back")}
        isLocked={signup.isLocked}
        scrollBehavior="inside"
      >
        <Stack gap={4}>
          {flow.mayExist && (step === "intro" || step === "problem") && (
            <Notice title={t("create.mayExist.title")}>
              {t("create.mayExist.description")}
            </Notice>
          )}
          {setup.data?.login ? (
            <MetaSignupSection
              kind={type}
              state={signup.state}
              isReady={signup.isReady}
              onStart={() => void signup.start()}
              onChoose={signup.choose}
              onRetry={signup.retry}
            />
          ) : setup.isError ? (
            <Notice tone="error">
              <Flex align="center" justify="space-between" gap={3} wrap="wrap">
                {t("create.signup.problem.setupFailed")}
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => void setup.refetch()}
                >
                  {tc("actions.retry")}
                </Button>
              </Flex>
            </Notice>
          ) : setup.data ? (
            <Notice tone="warning">
              {t(
                type === "INSTAGRAM"
                  ? "create.instagramDisabled"
                  : "create.officialDisabled",
              )}
            </Notice>
          ) : (
            <Skeleton h={12} borderRadius="lg" />
          )}
        </Stack>
      </AppModal>
    );
  }

  return (
    <AppModal
      isOpen={isOpen}
      onClose={handleClose}
      title={t(`create.stepTitle.${type}`)}
      titleIcon={<DeviceTypeIcon type={type} />}
      primaryActionLabel={t("create.generateQr")}
      onPrimaryAction={() => void flow.submit()}
      isPrimaryLoading={flow.isSubmitting}
      // The answer has the secret, which nothing can show or create again.
      isLocked={flow.isSubmitting}
      onCancelAction={handleBack}
      cancelActionLabel={tc("actions.back")}
      scrollBehavior="inside"
    >
      <Stack gap={4}>
        <FormField
          label={t("create.nameLabel")}
          placeholder={t("create.namePlaceholder")}
          helperText={t("create.nameHelper")}
          value={nameForm.formData.name}
          onChange={(value) => nameForm.setField("name", value)}
          error={nameForm.errors.name ? t("create.errors.required") : undefined}
          autoFocus
        />
        <CheckboxField
          label={t("create.syncHistory.label", { days: HISTORY_SYNC_DAYS })}
          description={t("create.syncHistory.description", {
            days: HISTORY_SYNC_DAYS,
          })}
          checked={flow.syncHistory}
          onChange={flow.setSyncHistory}
        />
      </Stack>
    </AppModal>
  );
}
