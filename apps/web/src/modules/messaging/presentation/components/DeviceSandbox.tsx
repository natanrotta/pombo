import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  Box,
  Button,
  chakra,
  Flex,
  Grid,
  Icon,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useLocation, useSearchParams } from "react-router-dom";
import { NumberField } from "@/shared/components/forms/NumberField";
import { SelectField } from "@/shared/components/forms/SelectField";
import {
  FiArrowUp,
  FiFile,
  FiFileText,
  FiFilm,
  FiGrid,
  FiHeart,
  FiImage,
  FiLink,
  FiList,
  FiMapPin,
  FiMic,
  FiPlayCircle,
  FiSmile,
  FiType,
  FiUser,
  type IconType,
} from "@/shared/components/icons";
import { Notice } from "@/shared/components/ui/Notice";
import { formatFullPhone } from "@/shared/utils/phone";
import type { Device } from "@/modules/devices";
import {
  SANDBOX_TEMPLATE_PARAM,
  sandboxTemplateVariables,
  type InitialTemplate,
} from "@/modules/templates";
import type { SandboxSendType } from "@/modules/messaging/domain/entities/Message";
import { SandboxContentFields } from "@/modules/messaging/presentation/components/SandboxContentFields";
import { SandboxPreview } from "@/modules/messaging/presentation/components/SandboxPreview";
import { SandboxRecipientField } from "@/modules/messaging/presentation/components/SandboxRecipientField";
import { useSandbox } from "@/modules/messaging/presentation/hooks/useSandbox";
import {
  MAX_BURST,
  clampCount,
  recipientPhone,
  sandboxTypesOf,
  type SandboxForm,
} from "@/modules/messaging/presentation/utils/sandboxForm";

const TYPE_ICONS: Record<SandboxSendType, IconType> = {
  text: FiType,
  image: FiImage,
  audio: FiMic,
  video: FiFilm,
  document: FiFile,
  sticker: FiSmile,
  gif: FiPlayCircle,
  location: FiMapPin,
  contacts: FiUser,
  buttons: FiGrid,
  list: FiList,
  cta_url: FiLink,
  heart: FiHeart,
  template: FiFileText,
};

/** The refusals worded in the person's language; any other gets the default
 *  title, with the API's own message under it. */
const KNOWN_REFUSALS = new Set([
  "DEVICE_OFFLINE",
  "WINDOW_CLOSED",
  "NUMBER_NOT_ON_WHATSAPP",
  "FIRST_CONTACT_LIMIT",
  "OUTREACH_PAUSED",
  "UPLOAD_QUOTA_EXCEEDED",
  "RECIPIENT_NOT_ALLOWED",
  "CHANNEL_NOT_SUPPORTED",
  "CHAT_NOT_FOUND",
  "MEDIA_NOT_FOUND",
  "MEDIA_TOO_LARGE",
  "TEMPLATE_NOT_SENDABLE",
  "TEMPLATE_VARIABLES_INVALID",
  "VALIDATION_ERROR",
  "RATE_LIMIT",
]);

interface DeviceSandboxProps {
  device: Pick<Device, "id" | "name" | "type" | "status">;
}

/**
 * The Sandbox tab of a device (`.sbx`): a real send on the left — the kinds of
 * message its channel sends (`CHANNEL_CAPABILITIES`), the recipient, the
 * content and how many — and on the right, what reaches the phone, with each
 * message's status as the queue sends it.
 */
export function DeviceSandbox({ device }: DeviceSandboxProps) {
  const { t } = useTranslation("sandbox");
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  // A link chose a template (Modelos' "Testar no sandbox"), with what was typed
  // there. Read once: the URL then forgets it, so another tab or a reload
  // starts as usual.
  const [initialTemplate, setInitialTemplate] =
    useState<InitialTemplate | null>(() => {
      const templateId = params.get(SANDBOX_TEMPLATE_PARAM);
      return templateId && sandboxTypesOf(device.type).includes("template")
        ? { templateId, variables: sandboxTemplateVariables(location.state) }
        : null;
    });
  useEffect(() => {
    if (!params.has(SANDBOX_TEMPLATE_PARAM)) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(SANDBOX_TEMPLATE_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);
  const sandbox = useSandbox(device, initialTemplate ? "template" : undefined);
  const { form, setField, types, refusal } = sandbox;
  const { formData, errors } = form;
  // Only the first time: back on the template type, it starts as usual.
  useEffect(() => {
    if (formData.type !== "template") setInitialTemplate(null);
  }, [formData.type]);

  const errorOf = useCallback(
    (field: keyof SandboxForm): string | undefined => {
      const code = errors[field];
      if (!code) return undefined;
      const [key, max] = code.split(":");
      return t(`errors.${key}`, { max });
    },
    [errors, t],
  );

  const typeOptions = useMemo(
    () => types.map((type) => ({ value: type, label: t(`type.${type}`) })),
    [types, t],
  );

  const recipient =
    formData.recipientMode === "phone" && formData.phone.trim()
      ? formatFullPhone(recipientPhone(formData))
      : formData.recipientMode === "group" && formData.groupJid
        ? formData.groupJid
        : "";

  const isBlocked =
    !sandbox.isOnline ||
    sandbox.isRateLimited ||
    sandbox.file.progress !== null;

  return (
    <Grid
      data-cy="device-sandbox"
      // The form beside the preview only where both have room; the form grows
      // with the screen up to a comfortable line length.
      templateColumns={{
        base: "1fr",
        lg: "minmax(360px, 440px) minmax(0, 1fr)",
        "2xl": "minmax(420px, 520px) minmax(0, 1fr)",
      }}
      // Edge to edge under the tabs, down to the bottom of the page.
      minH={{ lg: "calc(100dvh - 190px)" }}
      bg="bg.surface"
      borderTopWidth="1px"
      borderColor="border.subtle"
    >
      <chakra.form
        display="flex"
        flexDirection="column"
        gap={{ base: "5", md: "6" }}
        p={{ base: "5", md: "7" }}
        borderRightWidth={{ lg: "1px" }}
        borderBottomWidth={{ base: "1px", lg: "0" }}
        borderColor="border.subtle"
        noValidate
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          void sandbox.handleSend();
        }}
      >
        <Box>
          <Text as="h2" fontSize="sm" fontWeight="600" color="text.primary">
            {t("title")}
          </Text>
          <Text fontSize="sm" color="text.muted" mt="1" lineHeight="1.5">
            {t("description", { name: device.name })}
          </Text>
        </Box>

        {/* A list, not a grid of buttons: a channel has up to a dozen types,
            and the form stays short at any width. */}
        <SelectField
          label={t("typeLabel")}
          value={formData.type}
          onChange={(value) => sandbox.changeType(value as SandboxSendType)}
          options={typeOptions}
          data-cy="sandbox-type"
        />

        <SandboxRecipientField
          sandbox={sandbox}
          deviceId={device.id}
          errorOf={errorOf}
        />

        {device.type === "WHATSAPP_OFFICIAL" &&
          formData.type !== "template" && (
            <Notice tone="info">{t("windowHint")}</Notice>
          )}

        <SandboxContentFields
          sandbox={sandbox}
          deviceId={device.id}
          icon={TYPE_ICONS[formData.type]}
          errorOf={errorOf}
          initialTemplate={initialTemplate}
        />

        <Stack gap="3" mt="auto">
          {!sandbox.isOnline && (
            <Notice tone="warning">
              {t("offline", { name: device.name })}
            </Notice>
          )}
          {sandbox.hasUnanswered && (
            <Notice tone="warning" title={t("unanswered.title")}>
              {t("unanswered.body")}
            </Notice>
          )}
          {sandbox.isRateLimited ? (
            <Notice tone="error" title={t("refusal.codes.RATE_LIMIT")}>
              {/* The title is announced once; a tick a second is not. */}
              <chakra.span aria-live="off">
                {t("rateLimit.wait", { count: sandbox.secondsLeft })}
              </chakra.span>
            </Notice>
          ) : refusal ? (
            <Notice
              tone="error"
              title={
                KNOWN_REFUSALS.has(refusal.code)
                  ? t(`refusal.codes.${refusal.code}`)
                  : t("refusal.default")
              }
            >
              {refusal.message}
            </Notice>
          ) : null}

          <Flex
            align="flex-end"
            gap="2.5"
            pt="4"
            borderTopWidth="1px"
            borderColor="border.subtle"
          >
            <Box w="96px">
              <NumberField
                label={t("fields.count")}
                value={formData.count}
                onChange={(value) => setField("count", clampCount(value))}
                min={1}
                max={MAX_BURST}
                error={errorOf("count")}
              />
            </Box>
            <Box flex="1" />
            <Button
              type="submit"
              loading={sandbox.isSending}
              disabled={isBlocked}
            >
              {t("actions.send")}
              <Icon boxSize="3.5" aria-hidden>
                <FiArrowUp />
              </Icon>
            </Button>
          </Flex>
          <Text textStyle="caption" color="text.muted">
            {t("rateLimit.hint")}
          </Text>
        </Stack>
      </chakra.form>

      <SandboxPreview
        deviceId={device.id}
        channel={device.type}
        recipient={recipient}
        items={sandbox.items}
        isPaused={sandbox.isRateLimited}
        onClear={sandbox.clearItems}
      />
    </Grid>
  );
}
