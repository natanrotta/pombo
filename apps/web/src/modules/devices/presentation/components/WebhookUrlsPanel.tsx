import { memo, useState, type FormEvent } from "react";
import { Box, Button, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { FiLink, FiPlus } from "@/shared/components/icons";
import { ActionMenu } from "@/shared/components/ui/ActionMenu";
import { Panel } from "@/shared/components/ui/Panel";
import { ToneTile } from "@/shared/components/ui/ToneTile";
import { useNotify } from "@/shared/hooks/useNotify";
import { useUnsavedChangesGuard } from "@/shared/hooks/useUnsavedChangesGuard";
import { WebhookSecretField } from "@/modules/devices/presentation/components/WebhookSecretField";
import {
  useTestWebhook,
  useUpdateDeviceWebhooks,
} from "@/modules/devices/presentation/hooks/useDevices";
import {
  DEVICE_CAPABILITIES,
  type EventHook,
} from "@/modules/devices/presentation/utils/deviceCapabilities";
import {
  toWebhookUrl,
  validateWebhookUrl,
} from "@/modules/devices/presentation/utils/webhookUrl";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface WebhookUrlsPanelProps {
  device: Device;
}

/**
 * Eventos: one line per event the type of the device emits. A line with a
 * URL shows it (without the scheme) with a menu to edit, test or remove it; a
 * line without one has "Adicionar URL". Each line is saved on its own. The
 * signature of "Ao receber mensagem" closes the panel.
 */
export function WebhookUrlsPanel({ device }: WebhookUrlsPanelProps) {
  const { t } = useTranslation("devices");
  const hooks = DEVICE_CAPABILITIES[device.type].webhooks;

  return (
    <Panel
      data-cy="device-webhooks"
      icon={<ToneTile icon={FiLink} tone="info" />}
      title={t("webhooks.events")}
      description={t("webhooks.eventsDescription")}
    >
      <Box as="ul" listStyleType="none">
        {hooks.map((hook) => (
          <WebhookUrlRow
            key={hook}
            device={device}
            hook={hook}
            label={t(`webhooks.${hook}`)}
            hint={t(`webhooks.hints.${device.type}.${hook}`)}
            saved={device.webhooks[hook] ?? null}
          />
        ))}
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
  device: Device;
  hook: EventHook;
  label: string;
  hint: string;
  saved: string | null;
}

const WebhookUrlRow = memo(function WebhookUrlRow({
  device,
  hook,
  label,
  hint,
  saved,
}: WebhookUrlRowProps) {
  const { t } = useTranslation("devices");
  const { t: tc } = useTranslation("common");
  const { showSuccess, showError } = useNotify();
  const update = useUpdateDeviceWebhooks(device.id);
  const test = useTestWebhook(device.id);
  // `null` while not editing; the field's text while it is open.
  const [draft, setDraft] = useState<string | null>(null);
  const [isInvalid, setIsInvalid] = useState(false);
  const isEditing = draft !== null;
  useUnsavedChangesGuard(isEditing && draft !== (saved ?? ""));
  const id = `webhook-${hook}`;

  const close = () => {
    setDraft(null);
    setIsInvalid(false);
  };

  const save = (url: string | null) =>
    update.mutate(
      { [hook]: url },
      {
        onSuccess: () => {
          close();
          showSuccess(t(url ? "webhooks.urlSaved" : "webhooks.urlRemoved"));
        },
      },
    );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (draft === null) return;
    if (validateWebhookUrl(draft) !== null) {
      setIsInvalid(true);
      return;
    }
    save(toWebhookUrl(draft));
  };

  const handleTest = () =>
    test.mutate(hook, {
      onSuccess: ({ delivered, statusCode, error, latencyMs }) =>
        delivered
          ? showSuccess(
              t("webhooks.test.delivered", {
                hook: label,
                status: statusCode,
                latency: latencyMs,
              }),
            )
          : showError(
              null,
              t(`webhooks.test.failed.${error ?? "http_error"}`, {
                hook: label,
                status: statusCode,
              }),
            ),
    });

  return (
    <Box
      as="li"
      px="4"
      py="2.5"
      borderTopWidth="1px"
      borderColor="border.subtle"
      _first={{ borderTopWidth: 0 }}
      data-cy={`webhook-row-${hook}`}
    >
      <Flex
        align="center"
        gap="3"
        minH="9"
        wrap={{ base: "wrap", md: "nowrap" }}
      >
        <Flex align="baseline" gap="2" flex="1" minW="200px" wrap="wrap">
          <chakra.label
            htmlFor={id}
            fontSize="sm"
            fontWeight="600"
            color="text.primary"
          >
            {label}
          </chakra.label>
          <Text fontSize="xs" color="text.muted">
            {hint}
          </Text>
        </Flex>
        {isEditing ? null : saved ? (
          <Flex align="center" gap="2" minW={0}>
            <Box
              aria-hidden
              boxSize="6px"
              borderRadius="full"
              bg="text.muted"
              flexShrink={0}
            />
            <Text
              fontSize="xs"
              textStyle="mono"
              color="text.secondary"
              truncate
              maxW="360px"
              title={saved}
            >
              {saved.replace(/^https?:\/\//, "")}
            </Text>
            <ActionMenu
              triggerLabel={t("webhooks.urlActions", { hook: label })}
              items={[
                {
                  label: t("webhooks.editUrl"),
                  onClick: () => setDraft(saved),
                },
                {
                  label: t("webhooks.test.action"),
                  onClick: handleTest,
                  isDisabled: test.isPending,
                },
                {
                  label: t("webhooks.removeUrl"),
                  onClick: () => save(null),
                  isDanger: true,
                },
              ]}
            />
          </Flex>
        ) : (
          <Button
            variant="outline"
            size="sm"
            flexShrink={0}
            onClick={() => setDraft("")}
            aria-label={`${t("webhooks.addUrl")} · ${label}`}
          >
            <Icon>
              <FiPlus />
            </Icon>
            {t("webhooks.addUrl")}
          </Button>
        )}
      </Flex>
      {isEditing ? (
        <chakra.form onSubmit={handleSubmit} noValidate pt="2">
          <Flex align="flex-start" gap="2" maxW="720px">
            <Box flex="1" minW={0}>
              <FormField
                id={id}
                type="url"
                inputMode="url"
                placeholder="https://"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                textStyle="mono"
                fontSize="xs"
                value={draft}
                onChange={(next) => {
                  setDraft(next);
                  setIsInvalid(false);
                }}
                error={isInvalid ? t("webhooks.errors.invalid_url") : undefined}
              />
            </Box>
            <Button
              type="submit"
              size="sm"
              flexShrink={0}
              disabled={!draft.trim()}
              loading={update.isPending}
            >
              {tc("actions.save")}
            </Button>
            <Button variant="ghost" size="sm" flexShrink={0} onClick={close}>
              {tc("actions.cancel")}
            </Button>
          </Flex>
        </chakra.form>
      ) : null}
    </Box>
  );
});
