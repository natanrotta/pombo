import { useCallback, useEffect, useMemo, useState } from "react";
import { Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  API_TOKEN_RECIPIENT_RULES,
  API_TOKEN_SCOPES,
  type DeviceType,
} from "@pingo/shared-types";
import { CheckboxField } from "@/shared/components/forms/CheckboxField";
import { FormField } from "@/shared/components/forms/FormField";
import { AppModal } from "@/shared/components/ui/AppModal";
import { CopyField } from "@/shared/components/ui/CopyField";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { Notice } from "@/shared/components/ui/Notice";
import { SegmentedControl } from "@/shared/components/ui/SegmentedControl";
import { useFormState } from "@/shared/hooks/useFormState";
import { useCreateApiToken } from "@/modules/account/presentation/hooks/useApiTokens";
import {
  apiTokenValidators,
  buildApiTokenInput,
  INITIAL_API_TOKEN_FORM,
  type ApiTokenForm,
} from "@/modules/account/presentation/utils/apiTokenForm";

/** Adds or removes a value, keeping the order of the rest. */
function toggle<T>(values: T[], value: T, isOn: boolean): T[] {
  const others = values.filter((item) => item !== value);
  return isOn ? [...others, value] : others;
}

export interface CreatedToken {
  id: string;
  token: string;
}

interface CreateApiTokenModalProps {
  isOpen: boolean;
  onClose: () => void;
  devices: { id: string; name: string; type: DeviceType }[];
  /** Receives the clear token, which the screen shows until it closes. */
  onCreated: (created: CreatedToken) => void;
}

/**
 * A token for one device: its name, what it may do and to whom it may send.
 * Once created, its value is shown here once, to be copied.
 */
export function CreateApiTokenModal({
  isOpen,
  onClose,
  devices,
  onCreated,
}: CreateApiTokenModalProps) {
  const { t } = useTranslation("settings");
  const createToken = useCreateApiToken();
  const { formData, errors, setField, validate, reset } =
    useFormState<ApiTokenForm>(INITIAL_API_TOKEN_FORM, apiTokenValidators);
  const [token, setToken] = useState<string | null>(null);

  // The first device is chosen, so the radio group always has a stop.
  const firstDeviceId = devices[0]?.id ?? "";
  const hasChosen = devices.some(({ id }) => id === formData.deviceId);
  useEffect(() => {
    if (isOpen && !hasChosen && firstDeviceId) {
      setField("deviceId", firstDeviceId);
    }
  }, [isOpen, hasChosen, firstDeviceId, setField]);

  const handleClose = useCallback(() => {
    reset();
    setToken(null);
    onClose();
  }, [reset, onClose]);

  const handleCreate = () => {
    if (!validate()) return;
    createToken.mutate(buildApiTokenInput(formData), {
      onSuccess: ({ token: value, apiToken }) => {
        setToken(value);
        onCreated({ id: apiToken.id, token: value });
        // The mutation would keep the token until this page closes.
        createToken.reset();
      },
    });
  };

  const canSend = formData.scopes.includes("send");
  const deviceOptions = useMemo(
    () =>
      devices.map(({ id, name, type }) => ({
        value: id,
        label: name,
        icon: <DeviceTypeIcon type={type} boxSize={3.5} />,
      })),
    [devices],
  );
  const ruleOptions = useMemo(
    () =>
      API_TOKEN_RECIPIENT_RULES.map((rule) => ({
        value: rule,
        label: t(`apiToken.rule.${rule}`),
      })),
    [t],
  );

  if (token !== null) {
    return (
      <AppModal
        isOpen={isOpen}
        onClose={handleClose}
        title={t("apiToken.created.title")}
        primaryActionLabel={t("apiToken.created.done")}
        onPrimaryAction={handleClose}
        // A stray click must not lose a value that is never shown again.
        isDismissible={false}
      >
        <Stack gap={4}>
          <Notice tone="warning">{t("apiToken.created.description")}</Notice>
          <CopyField
            label={t("apiToken.created.label")}
            copyLabel={t("apiToken.created.copy")}
            value={token}
          />
        </Stack>
      </AppModal>
    );
  }

  const isMissing = !formData.name.trim() || formData.scopes.length === 0;

  return (
    <AppModal
      isOpen={isOpen}
      onClose={handleClose}
      title={t("apiToken.create.title")}
      primaryActionLabel={t("apiToken.create.submit")}
      onPrimaryAction={handleCreate}
      isPrimaryLoading={createToken.isPending}
      isPrimaryDisabled={isMissing || devices.length === 0}
      // The answer carries the only copy of the token: it must land here.
      isLocked={createToken.isPending}
      scrollBehavior="inside"
    >
      <Stack gap={5}>
        <FormField
          label={t("apiToken.create.name")}
          placeholder={t("apiToken.create.namePlaceholder")}
          maxLength={60}
          autoFocus
          value={formData.name}
          onChange={(value) => setField("name", value)}
          error={
            errors.name ? t("apiToken.create.errors.nameRequired") : undefined
          }
        />

        <Stack gap={3} role="group" aria-label={t("apiToken.create.scopes")}>
          <Text textStyle="label">{t("apiToken.create.scopes")}</Text>
          {API_TOKEN_SCOPES.map((scope) => (
            <CheckboxField
              key={scope}
              label={t(`apiToken.scope.${scope}`)}
              description={t(`apiToken.scopeHelper.${scope}`)}
              checked={formData.scopes.includes(scope)}
              onChange={(isOn) =>
                setField("scopes", toggle(formData.scopes, scope, isOn))
              }
            />
          ))}
          {errors.scopes && (
            <Text role="alert" fontSize="xs" color="status.error.fg">
              {t("apiToken.create.errors.scopeRequired")}
            </Text>
          )}
        </Stack>

        <Stack gap={2}>
          <Text textStyle="label">{t("apiToken.create.device")}</Text>
          {devices.length === 0 ? (
            <Notice tone="info">{t("apiToken.create.noDevices")}</Notice>
          ) : (
            <SegmentedControl
              variant="grid"
              ariaLabel={t("apiToken.create.device")}
              value={formData.deviceId}
              onChange={(value) => setField("deviceId", value)}
              options={deviceOptions}
            />
          )}
          {errors.deviceId && devices.length > 0 && (
            <Text role="alert" fontSize="xs" color="status.error.fg">
              {t("apiToken.create.errors.deviceRequired")}
            </Text>
          )}
        </Stack>

        {canSend && (
          <>
            <Stack gap={2}>
              <Text textStyle="label">{t("apiToken.create.rule")}</Text>
              <SegmentedControl
                isFitted
                ariaLabel={t("apiToken.create.rule")}
                value={formData.recipientRule}
                onChange={(value) => setField("recipientRule", value)}
                options={ruleOptions}
              />
              <Text textStyle="caption" color="text.muted">
                {t(`apiToken.ruleHelper.${formData.recipientRule}`)}
              </Text>
            </Stack>
            <CheckboxField
              label={t("apiToken.create.mediaUrls")}
              description={t("apiToken.create.mediaUrlsHelper")}
              checked={formData.allowMediaUrls}
              onChange={(isOn) => setField("allowMediaUrls", isOn)}
            />
          </>
        )}
      </Stack>
    </AppModal>
  );
}
