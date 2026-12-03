import { useCallback, useMemo } from "react";
import { Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { SelectField } from "@/shared/components/forms/SelectField";
import { SegmentedControl } from "@/shared/components/ui/SegmentedControl";
import { formatFullPhone, maskPhone } from "@/shared/utils/phone";
import { GroupRecipientField } from "@/modules/messaging/presentation/components/GroupRecipientField";
import { RecipientNumberField } from "@/modules/messaging/presentation/components/RecipientNumberField";
import type { SandboxState } from "@/modules/messaging/presentation/hooks/useSandbox";
import { useRecentRecipients } from "@/modules/messaging/presentation/hooks/useRecentRecipients";
import { useSandboxRecipients } from "@/modules/messaging/presentation/hooks/useSandboxRecipients";
import {
  recipientModesOf,
  recipientPhone,
  type RecipientMode,
  type SandboxForm,
} from "@/modules/messaging/presentation/utils/sandboxForm";

interface SandboxRecipientFieldProps {
  sandbox: SandboxState;
  deviceId: string;
  errorOf: (field: keyof SandboxForm) => string | undefined;
}

/** Who the test goes to: a phone, a group of the number, or (on Instagram,
 *  which has no phone) one of the conversations of the account. */
export function SandboxRecipientField({
  sandbox,
  deviceId,
  errorOf,
}: SandboxRecipientFieldProps) {
  const { t } = useTranslation("sandbox");
  const { form, setField, changeRecipientMode } = sandbox;
  const { formData } = form;
  const modes = recipientModesOf(formData.channel);
  const { recents, addRecipient, removeRecipient } = useRecentRecipients();

  const modeOptions = modes.map((mode) => ({
    value: mode,
    label: t(`recipient.modes.${mode}`),
  }));

  const setPhone = useCallback(
    (value: string) => setField("phone", maskPhone(value)),
    [setField],
  );
  const rememberPhone = useCallback(
    () => addRecipient(formData.phone),
    [addRecipient, formData.phone],
  );
  const finalPhone = recipientPhone(formData);

  return (
    <Stack gap="2">
      {modes.length > 1 && (
        <SegmentedControl<RecipientMode>
          ariaLabel={t("recipient.mode")}
          value={formData.recipientMode}
          onChange={changeRecipientMode}
          options={modeOptions}
        />
      )}
      {formData.recipientMode === "chat" ? (
        <ChatRecipientField
          deviceId={deviceId}
          value={formData.chatId}
          onChange={(chatId) => setField("chatId", chatId)}
          error={errorOf("chatId")}
        />
      ) : formData.recipientMode === "group" ? (
        <GroupRecipientField
          deviceId={deviceId}
          value={formData.groupJid}
          onChange={(groupJid) => setField("groupJid", groupJid)}
          error={errorOf("groupJid")}
        />
      ) : (
        <Stack gap="1.5">
          <RecipientNumberField
            label={t("recipient.label")}
            placeholder={t("fields.phonePlaceholder")}
            value={formData.phone}
            onChange={setPhone}
            error={errorOf("phone")}
            inputMode="tel"
            textStyle="mono"
            recents={recents}
            onSelectRecent={setPhone}
            onRemoveRecent={removeRecipient}
            onCommit={rememberPhone}
          />
          <Text role="status" textStyle="caption" color="text.muted">
            {/^\d{8,15}$/.test(finalPhone) && (
              <Text as="span" color="text.primary">
                {t("fields.finalPhone", {
                  phone: formatFullPhone(finalPhone),
                })}{" "}
              </Text>
            )}
            {t("fields.otherCountry")}
          </Text>
        </Stack>
      )}
    </Stack>
  );
}

interface ChatRecipientFieldProps {
  deviceId: string;
  value: string;
  onChange: (chatId: string) => void;
  error?: string;
}

/** One of the conversations of an Instagram account. The placeholder says
 *  whether the list is loading, empty or failed. */
function ChatRecipientField({
  deviceId,
  value,
  onChange,
  error,
}: ChatRecipientFieldProps) {
  const { t } = useTranslation("sandbox");
  const { data = [], isLoading, isError } = useSandboxRecipients(deviceId);
  const options = useMemo(
    () =>
      data.map((chat) => ({
        value: chat.id,
        label:
          [chat.name, chat.username && `@${chat.username}`]
            .filter(Boolean)
            .join(" · ") || chat.id,
      })),
    [data],
  );
  const placeholder = isError
    ? t("recipient.chatError")
    : isLoading
      ? t("recipient.chatLoading")
      : options.length === 0
        ? t("recipient.chatEmpty")
        : t("recipient.chatPlaceholder");

  return (
    <Stack gap="1.5">
      <SelectField
        label={t("recipient.chat")}
        placeholder={placeholder}
        options={options}
        value={value}
        onChange={onChange}
        error={error}
      />
      <Text textStyle="caption" color="text.muted">
        {t("recipient.chatHint")}
      </Text>
    </Stack>
  );
}
