import { useCallback } from "react";
import { Flex, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { API_TOKEN_SCOPES } from "@pingo/shared-types";
import { CheckboxField } from "@/shared/components/forms/CheckboxField";
import { FormField } from "@/shared/components/forms/FormField";
import { TextAreaField } from "@/shared/components/forms/TextAreaField";
import { AppModal } from "@/shared/components/ui/AppModal";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { useFormState } from "@/shared/hooks/useFormState";
import { useDevicesList } from "@/modules/devices";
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

interface CreateApiTokenModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Receives the clear token, to be shown once. */
  onCreated: (token: string) => void;
}

/** A token for one agent: what it may do, with which numbers and to whom. */
export function CreateApiTokenModal({
  isOpen,
  onClose,
  onCreated,
}: CreateApiTokenModalProps) {
  const { t } = useTranslation("settings");
  const { data: devices = [] } = useDevicesList();
  const createToken = useCreateApiToken();
  const { formData, errors, setField, validate, reset } =
    useFormState<ApiTokenForm>(INITIAL_API_TOKEN_FORM, apiTokenValidators);

  const handleClose = useCallback(() => {
    reset();
    onClose();
  }, [reset, onClose]);

  const handleCreate = () => {
    if (!validate()) return;
    createToken.mutate(buildApiTokenInput(formData), {
      onSuccess: ({ token }) => {
        handleClose();
        onCreated(token);
        // The mutation would keep the token until this page closes.
        createToken.reset();
      },
    });
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={handleClose}
      title={t("apiToken.create.title")}
      primaryActionLabel={t("apiToken.create.submit")}
      onPrimaryAction={handleCreate}
      isPrimaryLoading={createToken.isPending}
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

        {devices.length > 0 && (
          <Stack gap={3} role="group" aria-label={t("apiToken.create.devices")}>
            <Stack gap={0.5}>
              <Text textStyle="label">{t("apiToken.create.devices")}</Text>
              <Text textStyle="caption" color="text.muted">
                {t("apiToken.create.devicesHelper")}
              </Text>
            </Stack>
            {devices.map((device) => (
              <CheckboxField
                key={device.id}
                label={
                  <Flex as="span" align="center" gap={1.5}>
                    <DeviceTypeIcon type={device.type} />
                    {device.name}
                  </Flex>
                }
                checked={formData.deviceIds.includes(device.id)}
                onChange={(isOn) =>
                  setField(
                    "deviceIds",
                    toggle(formData.deviceIds, device.id, isOn),
                  )
                }
              />
            ))}
          </Stack>
        )}

        {formData.scopes.includes("send") && (
          <>
            <TextAreaField
              label={t("apiToken.create.recipients")}
              placeholder={"5511999999999\n120363000000000000@g.us"}
              helperText={t("apiToken.create.recipientsHelper")}
              rows={3}
              value={formData.recipients}
              onChange={(value) => setField("recipients", value)}
              error={
                errors.recipients
                  ? t("apiToken.create.errors.recipientsInvalid")
                  : undefined
              }
            />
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
