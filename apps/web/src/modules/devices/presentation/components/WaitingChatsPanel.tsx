import { Box, Code, Flex, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { WAITING_LIMITS, type WaitingSettings } from "@pingo/shared-types";
import { Trans, useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { NumberField } from "@/shared/components/forms/NumberField";
import { FiClock } from "@/shared/components/icons";
import { Notice } from "@/shared/components/ui/Notice";
import { Panel } from "@/shared/components/ui/Panel";
import { SaveButton } from "@/shared/components/ui/SaveButton";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { useUnsavedChangesGuard } from "@/shared/hooks/useUnsavedChangesGuard";
import { ToneTile } from "@/modules/devices/presentation/components/ToneTile";
import { WebhookSecretField } from "@/modules/devices/presentation/components/WebhookSecretField";
import { WebhookTestButton } from "@/modules/devices/presentation/components/WebhookTestButton";
import { useUpdateDeviceWebhooks } from "@/modules/devices/presentation/hooks/useDevices";
import { DEVICE_CAPABILITIES } from "@/modules/devices/presentation/utils/deviceCapabilities";
import {
  isTestable,
  toWebhookUrl,
  validateWebhookUrl,
} from "@/modules/devices/presentation/utils/webhookUrl";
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

const validators = {
  url: validateWebhookUrl,
  maxChats: validateLimit("maxChats"),
  maxWaitMinutes: validateLimit("maxWaitMinutes"),
  messagesPerChat: validateLimit("messagesPerChat"),
};

const formOf = (device: Device): WaitingForm => ({
  url: device.webhooks.onWaiting ?? "",
  ...device.waiting,
});

interface WaitingChatsPanelProps {
  device: Device;
}

/**
 * The waiting-chats notice: one webhook for many chats that wait for an
 * answer, called when the first of its three limits is reached. Saved by its
 * own Salvar.
 */
export function WaitingChatsPanel({ device }: WaitingChatsPanelProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const { hasMessagingWindow, hasTemplates } = DEVICE_CAPABILITIES[device.type];
  const form = useFormState<WaitingForm>(formOf(device), validators);
  const update = useUpdateDeviceWebhooks(device.id);
  useUnsavedChangesGuard(form.isDirty);
  const isOn = device.webhooks.onWaiting !== null;

  const handleSave = () => {
    if (!form.validate()) return;
    const { url, ...waiting } = form.formData;
    const onWaiting = toWebhookUrl(url);
    update.mutate(
      { onWaiting, waiting },
      {
        onSuccess: (saved) => {
          form.reset(formOf(saved));
          showSuccess(t(onWaiting ? "waiting.saved" : "waiting.off"));
        },
      },
    );
  };

  return (
    <Panel
      data-cy="waiting-chats"
      icon={<ToneTile icon={FiClock} tone={isOn ? "success" : "neutral"} />}
      title={t("waiting.title")}
      actions={
        <>
          <StatusBadge
            status={isOn ? "success" : "neutral"}
            label={t(isOn ? "waiting.status.on" : "waiting.status.off")}
          />
          <SaveButton
            isDirty={form.isDirty}
            isSaving={update.isPending}
            onClick={handleSave}
          />
        </>
      }
    >
      <Stack gap="4" px="4" py="4">
        <Text fontSize="sm" color="text.secondary">
          {t(
            hasMessagingWindow
              ? "waiting.officialDescription"
              : "waiting.description",
          )}
        </Text>
        {device.webhooks.onWaiting && device.webhooks.onReceive ? (
          <Notice>{t("waiting.bothOn")}</Notice>
        ) : null}
        <Flex gap="2" align="flex-start" maxW="720px">
          <Box flex="1" minW={0}>
            <FormField
              label={t("waiting.url")}
              type="url"
              inputMode="url"
              placeholder="https://"
              autoComplete="off"
              spellCheck={false}
              textStyle="mono"
              fontSize="xs"
              value={form.formData.url}
              onChange={(value) => form.setField("url", value)}
              error={
                form.errors.url ? t("webhooks.errors.invalid_url") : undefined
              }
              helperText={t("waiting.urlHelper")}
            />
          </Box>
          {/* Level with the input, under the label. */}
          <Box pt="6">
            <WebhookTestButton
              deviceId={device.id}
              hook="onWaiting"
              label={t("webhooks.onWaiting")}
              canTest={isTestable(form.formData.url, device.webhooks.onWaiting)}
            />
          </Box>
        </Flex>
        <SimpleGrid columns={{ base: 1, md: 3 }} gap="4">
          {LIMITS.map((field) => (
            <Stack key={field} gap="1">
              <NumberField
                label={t(`waiting.${field}`)}
                value={form.formData[field]}
                onChange={(value) => form.setField(field, value)}
                min={WAITING_LIMITS[field].min}
                max={WAITING_LIMITS[field].max}
                error={
                  form.errors[field]
                    ? t("waiting.outOfRange", WAITING_LIMITS[field])
                    : undefined
                }
              />
              <Text fontSize="xs" color="text.muted">
                {t(`waiting.${field}Helper`)}
              </Text>
            </Stack>
          ))}
        </SimpleGrid>
        <Stack
          as="section"
          aria-label={t("waiting.rulesLabel")}
          gap="2"
          p="3"
          bg="bg.sunken"
          borderWidth="1px"
          borderColor="border.subtle"
          borderRadius="md"
          fontSize="xs"
          color="text.secondary"
        >
          <Text>
            <Trans
              t={t}
              i18nKey="waiting.howTo"
              components={{ tool: <Code size="sm" textStyle="mono" /> }}
            />
          </Text>
          {hasMessagingWindow ? (
            <Text>
              {t(
                hasTemplates
                  ? "waiting.windowNote"
                  : "waiting.windowNoteNoTemplate",
              )}
            </Text>
          ) : null}
        </Stack>
      </Stack>
      <WebhookSecretField
        deviceId={device.id}
        field="onWaitingSecret"
        isConfigured={device.hasWaitingSecret}
        title={t("waiting.secretTitle")}
        description={t("waiting.secretDescription")}
      />
    </Panel>
  );
}
