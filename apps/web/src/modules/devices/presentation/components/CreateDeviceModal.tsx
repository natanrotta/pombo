import { useCallback } from "react";
import { Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { AppModal } from "@/shared/components/ui/AppModal";
import { Notice } from "@/shared/components/ui/Notice";
import { FormField } from "@/shared/components/forms/FormField";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { DeviceTypePicker } from "@/modules/devices/presentation/components/DeviceTypePicker";
import { InstagramDeviceFields } from "@/modules/devices/presentation/components/InstagramDeviceFields";
import { InstagramSetupChecklist } from "@/modules/devices/presentation/components/InstagramSetupChecklist";
import { OfficialDeviceFields } from "@/modules/devices/presentation/components/OfficialDeviceFields";
import { OfficialSetupChecklist } from "@/modules/devices/presentation/components/OfficialSetupChecklist";
import { WebhookSecretReveal } from "@/modules/devices/presentation/components/WebhookSecretReveal";
import { useCreateDeviceFlow } from "@/modules/devices/presentation/hooks/useCreateDeviceFlow";
import { useInstagramSetup } from "@/modules/devices/presentation/hooks/useInstagramDevices";
import { useOfficialSetup } from "@/modules/devices/presentation/hooks/useOfficialDevices";

/** Whether this server has it. If the check fails, the registration itself
 *  says what is wrong. */
const isEnabled = ({
  data,
  isError,
}: {
  data?: { enabled: boolean };
  isError: boolean;
}): boolean | undefined => data?.enabled ?? (isError || undefined);

const TITLES = {
  WHATSAPP: "create.title",
  WHATSAPP_OFFICIAL: "create.officialTitle",
  INSTAGRAM: "create.instagramTitle",
} as const;

interface CreateDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Three steps: (1) the type → (2) its data → (3) the one-time webhookSecret
 * (and, for an official device, what is left to do in Meta's console), then the
 * new device's detail page. The secret is shown exactly once — the modal never
 * re-fetches it.
 */
export function CreateDeviceModal({ isOpen, onClose }: CreateDeviceModalProps) {
  const { t } = useTranslation("devices");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const setupQuery = useOfficialSetup(isOpen);
  const instagramSetupQuery = useInstagramSetup(isOpen);
  const flow = useCreateDeviceFlow();
  const { type, created, close, nameForm, officialForm, instagramForm } = flow;

  const handleClose = useCallback(() => {
    close();
    onClose();
  }, [close, onClose]);

  const handleGoToDevice = useCallback(() => {
    if (!created) return;
    const path = ROUTE_PATHS.deviceDetail.replace(":id", created.id);
    handleClose();
    navigate(path);
  }, [created, handleClose, navigate]);

  if (created) {
    return (
      <AppModal
        isOpen={isOpen}
        onClose={handleGoToDevice}
        title={t("secret.title")}
        primaryActionLabel={t("secret.goToDevice")}
        onPrimaryAction={handleGoToDevice}
        scrollBehavior="inside"
      >
        <Stack gap={6}>
          <WebhookSecretReveal secret={created.webhookSecret} />
          {type === "WHATSAPP_OFFICIAL" && <OfficialSetupChecklist />}
          {type === "INSTAGRAM" && <InstagramSetupChecklist />}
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
        scrollBehavior="inside"
      >
        <DeviceTypePicker
          enabled={{
            WHATSAPP_OFFICIAL: isEnabled(setupQuery),
            INSTAGRAM: isEnabled(instagramSetupQuery),
          }}
          onSelect={flow.chooseType}
        />
      </AppModal>
    );
  }

  return (
    <AppModal
      isOpen={isOpen}
      onClose={handleClose}
      title={t(TITLES[type])}
      primaryActionLabel={t("create.submit")}
      onPrimaryAction={() => void flow.submit()}
      isPrimaryLoading={flow.isSubmitting}
      // The answer has the secret, which nothing can show or create again.
      isLocked={flow.isSubmitting}
      onCancelAction={flow.goBack}
      cancelActionLabel={tc("actions.back")}
      scrollBehavior="inside"
    >
      {type !== "WHATSAPP" ? (
        <Stack gap={4}>
          {type === "INSTAGRAM" ? (
            <InstagramDeviceFields
              formData={instagramForm.formData}
              errors={instagramForm.errors}
              onChange={instagramForm.setField}
            />
          ) : (
            <OfficialDeviceFields
              formData={officialForm.formData}
              errors={officialForm.errors}
              onChange={officialForm.setField}
            />
          )}
          {flow.mayExist && (
            <Notice title={t("create.mayExist.title")}>
              {t("create.mayExist.description")}
            </Notice>
          )}
        </Stack>
      ) : (
        <FormField
          label={t("create.nameLabel")}
          placeholder={t("create.namePlaceholder")}
          value={nameForm.formData.name}
          onChange={(value) => nameForm.setField("name", value)}
          error={nameForm.errors.name ? t("create.errors.required") : undefined}
          autoFocus
        />
      )}
    </AppModal>
  );
}
