import { useCallback, useEffect, useRef } from "react";
import { Flex, SimpleGrid, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { SaveButton } from "@/shared/components/ui/SaveButton";
import { FormField } from "@/shared/components/forms/FormField";
import { useDetailPageController } from "@/shared/hooks/useDetailPageController";
import { useUnsavedChangesGuard } from "@/shared/hooks/useUnsavedChangesGuard";
import { ReceiveSecretField } from "@/modules/devices/presentation/components/ReceiveSecretField";
import { useUpdateDeviceWebhooks } from "@/modules/devices/presentation/hooks/useDevices";
import type {
  Device,
  DeviceWebhooks,
} from "@/modules/devices/domain/entities/Device";

type WebhooksForm = Record<keyof DeviceWebhooks, string>;

const FIELDS: (keyof DeviceWebhooks)[] = [
  "onConnect",
  "onDisconnect",
  "onReceive",
  "onSend",
  "onMessageStatus",
  "onAlert",
];

/** Builds one value per hook. */
const mapFields = <T,>(
  value: (field: keyof DeviceWebhooks) => T,
): Record<keyof DeviceWebhooks, T> =>
  Object.fromEntries(FIELDS.map((field) => [field, value(field)])) as Record<
    keyof DeviceWebhooks,
    T
  >;

const isHttpUrl = (value: string): boolean =>
  /^https?:\/\//i.test(value.trim());

// Empty string clears the hook (→ null); otherwise send the trimmed URL.
const toPayloadValue = (value: string): string | null =>
  value.trim() === "" ? null : value.trim();

interface DeviceWebhooksSectionProps {
  device: Device;
}

const validationSchema = mapFields(
  () => (value: string) =>
    value === "" || isHttpUrl(value) ? null : "invalid_url",
);

/** Per-event webhook URLs with autosave (1500ms debounce). */
export function DeviceWebhooksSection({ device }: DeviceWebhooksSectionProps) {
  const { t } = useTranslation("devices");
  const updateWebhooks = useUpdateDeviceWebhooks(device.id);

  const handleSave = useCallback(
    async (data: WebhooksForm) => {
      await updateWebhooks.mutateAsync(
        mapFields((field) => toPayloadValue(data[field])),
      );
    },
    [updateWebhooks],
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
    reset(mapFields((field) => device.webhooks[field] ?? ""));
    seededRef.current = true;
  }, [device.webhooks, reset]);

  return (
    <SectionCard>
      <Text textStyle="title" color="text.primary" mb={1}>
        {t("webhooks.title")}
      </Text>
      <Text textStyle="caption" color="text.muted" mb={4}>
        {t("webhooks.description")}
      </Text>

      <SimpleGrid columns={{ base: 1, md: 2 }} columnGap={4} rowGap={3}>
        {FIELDS.map((field) => (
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

      <ReceiveSecretField device={device} />
    </SectionCard>
  );
}
