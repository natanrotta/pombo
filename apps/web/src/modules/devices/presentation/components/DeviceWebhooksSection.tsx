import { useCallback, useEffect, useMemo, useRef } from "react";
import { Flex, SimpleGrid, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { SaveButton } from "@/shared/components/ui/SaveButton";
import { FormField } from "@/shared/components/forms/FormField";
import { useDetailPageController } from "@/shared/hooks/useDetailPageController";
import { useUnsavedChangesGuard } from "@/shared/hooks/useUnsavedChangesGuard";
import { WebhookSecretField } from "@/modules/devices/presentation/components/WebhookSecretField";
import { useUpdateDeviceWebhooks } from "@/modules/devices/presentation/hooks/useDevices";
import {
  toWebhookUrl,
  validateWebhookUrl,
} from "@/modules/devices/presentation/utils/webhookUrl";
import {
  DEVICE_CAPABILITIES,
  type EventHook,
} from "@/modules/devices/presentation/utils/deviceCapabilities";
import type { Device } from "@/modules/devices/domain/entities/Device";

/** Only the hooks of the type of the device: the others are never sent. */
type WebhooksForm = Partial<Record<EventHook, string>>;

/** Builds one value per hook. */
const mapHooks = <T,>(
  hooks: readonly EventHook[],
  value: (hook: EventHook) => T,
): Partial<Record<EventHook, T>> =>
  Object.fromEntries(hooks.map((hook) => [hook, value(hook)]));

interface DeviceWebhooksSectionProps {
  device: Device;
}

/** Per-event webhook URLs with autosave (1500ms debounce). */
export function DeviceWebhooksSection({ device }: DeviceWebhooksSectionProps) {
  const { t } = useTranslation("devices");
  const updateWebhooks = useUpdateDeviceWebhooks(device.id);
  const hooks = DEVICE_CAPABILITIES[device.type].webhooks;
  const validationSchema = useMemo(
    () => mapHooks(hooks, () => validateWebhookUrl),
    [hooks],
  );

  const handleSave = useCallback(
    async (data: WebhooksForm) => {
      await updateWebhooks.mutateAsync(
        mapHooks(hooks, (hook) => toWebhookUrl(data[hook] ?? "")),
      );
    },
    [updateWebhooks, hooks],
  );

  const {
    localData,
    isDirty,
    isSaving,
    errors,
    handleFieldChange,
    handleManualSave,
    reset,
  } = useDetailPageController<WebhooksForm>({
    onSave: handleSave,
    delay: 1500,
    flushOnUnmount: true,
    autoSaveMessage: t("webhooks.saved"),
    validationSchema,
  });
  useUnsavedChangesGuard(isDirty);

  // Seed from the device exactly once (autosave owns the state afterwards).
  const seededRef = useRef(false);
  useEffect(() => {
    if (seededRef.current) return;
    reset(mapHooks(hooks, (hook) => device.webhooks[hook] ?? ""));
    seededRef.current = true;
  }, [device.webhooks, hooks, reset]);

  return (
    <SectionCard data-cy="device-webhooks">
      <Text textStyle="title" color="text.primary" mb={1}>
        {t("webhooks.title")}
      </Text>
      <Text textStyle="caption" color="text.muted" mb={4}>
        {t("webhooks.description")}
      </Text>

      <SimpleGrid columns={{ base: 1, md: 2 }} columnGap={4} rowGap={3}>
        {hooks.map((field) => (
          <FormField
            key={field}
            label={t(`webhooks.${field}`)}
            placeholder="https://"
            value={localData[field] ?? ""}
            onChange={(value) => handleFieldChange(field, value)}
            error={errors[field] ? t("webhooks.errors.invalid_url") : undefined}
          />
        ))}
      </SimpleGrid>

      <Flex justify="flex-end" mt={4}>
        <SaveButton
          isDirty={isDirty}
          isSaving={isSaving}
          onClick={handleManualSave}
        />
      </Flex>

      <WebhookSecretField
        deviceId={device.id}
        field="onReceiveSecret"
        isConfigured={device.hasReceiveSecret}
        title={t("receiveSecret.title")}
        description={t("receiveSecret.description")}
      />
    </SectionCard>
  );
}
