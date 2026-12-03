import { memo, useMemo } from "react";
import { Box, chakra, Grid, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { FiLink } from "@/shared/components/icons";
import { Panel } from "@/shared/components/ui/Panel";
import { SaveButton } from "@/shared/components/ui/SaveButton";
import {
  useFormState,
  type ValidationSchema,
} from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { useUnsavedChangesGuard } from "@/shared/hooks/useUnsavedChangesGuard";
import { ToneTile } from "@/modules/devices/presentation/components/ToneTile";
import { WebhookSecretField } from "@/modules/devices/presentation/components/WebhookSecretField";
import { WebhookTestButton } from "@/modules/devices/presentation/components/WebhookTestButton";
import { useUpdateDeviceWebhooks } from "@/modules/devices/presentation/hooks/useDevices";
import {
  DEVICE_CAPABILITIES,
  type EventHook,
} from "@/modules/devices/presentation/utils/deviceCapabilities";
import {
  isTestable,
  toWebhookUrl,
  validateWebhookUrl,
} from "@/modules/devices/presentation/utils/webhookUrl";
import type {
  Device,
  DeviceWebhooks,
} from "@/modules/devices/domain/entities/Device";

/** Only the hooks of the type of the device: the others are never sent. */
type UrlsForm = Partial<Record<EventHook, string>>;

interface WebhookUrlsPanelProps {
  device: Device;
}

/**
 * Webhooks: one URL per event the type of the device emits, all saved by one
 * Salvar, and a Testar per event.
 */
export function WebhookUrlsPanel({ device }: WebhookUrlsPanelProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const hooks = DEVICE_CAPABILITIES[device.type].webhooks;
  const validators = useMemo<ValidationSchema<UrlsForm>>(
    () => Object.fromEntries(hooks.map((hook) => [hook, validateWebhookUrl])),
    [hooks],
  );
  const form = useFormState<UrlsForm>(
    urlsOf(hooks, device.webhooks),
    validators,
  );
  const update = useUpdateDeviceWebhooks(device.id);
  useUnsavedChangesGuard(form.isDirty);

  const handleSave = () => {
    if (!form.validate()) return;
    update.mutate(
      Object.fromEntries(
        hooks.map((hook) => [hook, toWebhookUrl(form.formData[hook] ?? "")]),
      ),
      {
        onSuccess: (saved) => {
          form.reset(urlsOf(hooks, saved.webhooks));
          showSuccess(t("webhooks.saved"));
        },
      },
    );
  };

  return (
    <Panel
      data-cy="device-webhooks"
      icon={<ToneTile icon={FiLink} tone="info" />}
      title={t("webhooks.title")}
      description={t("webhooks.description")}
      actions={
        <SaveButton
          isDirty={form.isDirty}
          isSaving={update.isPending}
          onClick={handleSave}
        />
      }
    >
      <Box as="ul" listStyleType="none">
        {hooks.map((hook) => {
          const draft = form.formData[hook] ?? "";
          return (
            <WebhookUrlRow
              key={hook}
              deviceId={device.id}
              hook={hook}
              label={t(`webhooks.${hook}`)}
              hint={t(`webhooks.hints.${device.type}.${hook}`)}
              value={draft}
              error={
                form.errors[hook] ? t("webhooks.errors.invalid_url") : undefined
              }
              canTest={isTestable(draft, device.webhooks[hook])}
              onChange={form.setField}
            />
          );
        })}
      </Box>
      <WebhookSecretField
        deviceId={device.id}
        field="onReceiveSecret"
        isConfigured={device.hasReceiveSecret}
        title={t("receiveSecret.title")}
        description={t("receiveSecret.description")}
      />
    </Panel>
  );
}

interface WebhookUrlRowProps {
  deviceId: string;
  hook: EventHook;
  label: string;
  hint: string;
  value: string;
  error?: string;
  canTest: boolean;
  onChange: (hook: EventHook, value: string) => void;
}

const WebhookUrlRow = memo(function WebhookUrlRow({
  deviceId,
  hook,
  label,
  hint,
  value,
  error,
  canTest,
  onChange,
}: WebhookUrlRowProps) {
  const id = `webhook-${hook}`;
  return (
    <Grid
      as="li"
      templateColumns={{ base: "1fr", md: "220px minmax(0, 1fr) auto" }}
      gap={{ base: "2", md: "3.5" }}
      alignItems={{ md: "center" }}
      px="4"
      py="2.5"
      borderTopWidth="1px"
      borderColor="border.subtle"
      _first={{ borderTopWidth: 0 }}
    >
      <Stack gap="0">
        <chakra.label
          htmlFor={id}
          fontSize="sm"
          fontWeight="500"
          color="text.primary"
        >
          {label}
        </chakra.label>
        <Text fontSize="xs" color="text.muted">
          {hint}
        </Text>
      </Stack>
      <FormField
        id={id}
        type="url"
        inputMode="url"
        placeholder="https://"
        autoComplete="off"
        spellCheck={false}
        textStyle="mono"
        fontSize="xs"
        value={value}
        onChange={(next) => onChange(hook, next)}
        error={error}
      />
      <Box justifySelf={{ base: "start", md: "auto" }}>
        <WebhookTestButton
          deviceId={deviceId}
          hook={hook}
          label={label}
          canTest={canTest}
        />
      </Box>
    </Grid>
  );
});

const urlsOf = (
  hooks: readonly EventHook[],
  webhooks: DeviceWebhooks,
): UrlsForm =>
  Object.fromEntries(hooks.map((hook) => [hook, webhooks[hook] ?? ""]));
