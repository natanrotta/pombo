import { useCallback, useEffect, useRef } from "react";
import { Box, Flex, SimpleGrid, Text } from "@chakra-ui/react";
import { WAITING_LIMITS, type WaitingSettings } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import { Notice } from "@/shared/components/ui/Notice";
import { SaveButton } from "@/shared/components/ui/SaveButton";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { FormField } from "@/shared/components/forms/FormField";
import { NumberField } from "@/shared/components/forms/NumberField";
import { useDetailPageController } from "@/shared/hooks/useDetailPageController";
import { useUnsavedChangesGuard } from "@/shared/hooks/useUnsavedChangesGuard";
import { WebhookSecretField } from "@/modules/devices/presentation/components/WebhookSecretField";
import { useUpdateDeviceWebhooks } from "@/modules/devices/presentation/hooks/useDevices";
import {
  toWebhookUrl,
  validateWebhookUrl,
} from "@/modules/devices/presentation/utils/webhookUrl";
import { DEVICE_CAPABILITIES } from "@/modules/devices/presentation/utils/deviceCapabilities";
import type { Device } from "@/modules/devices/domain/entities/Device";

type WaitingForm = Record<keyof WaitingSettings, number> & { url: string };

const LIMITS: (keyof WaitingSettings)[] = [
  "maxChats",
  "maxWaitMinutes",
  "messagesPerChat",
];

const validateLimit = (field: keyof WaitingSettings) => (value: number) => {
  const { min, max } = WAITING_LIMITS[field];
  return Number.isInteger(value) && value >= min && value <= max
    ? null
    : "out_of_range";
};

const validationSchema = {
  url: validateWebhookUrl,
  maxChats: validateLimit("maxChats"),
  maxWaitMinutes: validateLimit("maxWaitMinutes"),
  messagesPerChat: validateLimit("messagesPerChat"),
};

interface WaitingChatsSectionProps {
  device: Device;
}

/** One webhook for many chats that wait for an answer, with autosave. */
export function WaitingChatsSection({ device }: WaitingChatsSectionProps) {
  const { t } = useTranslation("devices");
  const updateWebhooks = useUpdateDeviceWebhooks(device.id);
  const { hasMessagingWindow, hasTemplates } =
    DEVICE_CAPABILITIES[device.type];

  const handleSave = useCallback(
    async ({ url, ...waiting }: WaitingForm) => {
      await updateWebhooks.mutateAsync({
        onWaiting: toWebhookUrl(url),
        waiting,
      });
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
  } = useDetailPageController<WaitingForm>({
    onSave: handleSave,
    delay: 1500,
    flushOnUnmount: true,
    autoSaveMessage: t("waiting.saved"),
    validationSchema,
  });
  useUnsavedChangesGuard(isDirty);

  // Seed from the device exactly once (autosave owns the state afterwards).
  const seededRef = useRef(false);
  useEffect(() => {
    if (seededRef.current) return;
    reset({ url: device.webhooks.onWaiting ?? "", ...device.waiting });
    seededRef.current = true;
  }, [device, reset]);

  return (
    <SectionCard data-cy="waiting-chats">
      <Text textStyle="title" color="text.primary" mb={1}>
        {t("waiting.title")}
      </Text>
      <Text textStyle="caption" color="text.muted" mb={4}>
        {t(
          hasMessagingWindow
            ? "waiting.officialDescription"
            : "waiting.description",
        )}
      </Text>

      <Flex direction="column" gap={4}>
        {device.webhooks.onWaiting && device.webhooks.onReceive && (
          <Notice>{t("waiting.bothOn")}</Notice>
        )}
        <FormField
          label={t("waiting.url")}
          placeholder="https://"
          value={localData.url ?? ""}
          onChange={(value) => handleFieldChange("url", value)}
          error={errors.url ? t("webhooks.errors.invalid_url") : undefined}
        />
        <SimpleGrid columns={{ base: 1, md: 3 }} gap={4}>
          {LIMITS.map((field) => (
            <Box key={field}>
              <NumberField
                label={t(`waiting.${field}`)}
                // Not seeded yet on the first render.
                value={localData[field] ?? device.waiting[field]}
                onChange={(value) => handleFieldChange(field, value)}
                min={WAITING_LIMITS[field].min}
                max={WAITING_LIMITS[field].max}
                error={
                  errors[field]
                    ? t("waiting.outOfRange", WAITING_LIMITS[field])
                    : undefined
                }
              />
              <Text textStyle="caption" color="text.muted" mt={1}>
                {t(`waiting.${field}Helper`)}
              </Text>
            </Box>
          ))}
        </SimpleGrid>
        <Text textStyle="caption" color="text.muted">
          {t("waiting.howTo")}
        </Text>
        {hasMessagingWindow && (
          <Text textStyle="caption" color="text.muted">
            {t(
              hasTemplates
                ? "waiting.windowNote"
                : "waiting.windowNoteNoTemplate",
            )}
          </Text>
        )}
      </Flex>

      <Flex justify="flex-end" mt={4}>
        <SaveButton
          isDirty={isDirty}
          isSaving={isSaving}
          onClick={handleManualSave}
        />
      </Flex>

      <WebhookSecretField
        deviceId={device.id}
        field="onWaitingSecret"
        isConfigured={device.hasWaitingSecret}
        title={t("waiting.secretTitle")}
        description={t("waiting.secretDescription")}
      />
    </SectionCard>
  );
}
