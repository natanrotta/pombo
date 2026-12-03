import { useCallback, useMemo, useState, type FormEvent } from "react";
import { Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { SelectField } from "@/shared/components/forms/SelectField";
import { AppModal } from "@/shared/components/ui/AppModal";
import { Notice } from "@/shared/components/ui/Notice";
import { AppError } from "@/core/errors/AppError";
import { useNotify } from "@/shared/hooks/useNotify";
import {
  formatFullPhone,
  maskPhone,
  toInternationalDigits,
} from "@/shared/utils/phone";
import type { Device } from "@/modules/devices";
import { RecipientNumberField, useRecentRecipients } from "@/modules/messaging";
import { startsChats } from "@/modules/conversations/presentation/utils/startsChats";
import { useStartChat } from "@/modules/conversations/presentation/hooks/useConversations";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

/** E.164: a non-zero first digit, 8 to 15 in all (as the API checks). */
const E164_DIGITS = /^[1-9]\d{7,14}$/;

interface NewChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  devices: readonly Device[];
  /** The chat is open from here: the inbox shows it. */
  onStarted: (chat: Chat) => void;
}

/**
 * "Nova conversa": a device and a number. The API finds the person's chat or
 * creates it (and brings back one that was deleted); nothing is sent. On an
 * official number whose window is closed, the conversation then offers the
 * templates for the first message.
 */
export function NewChatModal({
  isOpen,
  onClose,
  devices,
  onStarted,
}: NewChatModalProps) {
  const { t } = useTranslation("conversations");
  const { showError } = useNotify();
  const eligible = useMemo(() => devices.filter(startsChats), [devices]);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const deviceId =
    eligible.find(({ id }) => id === chosenId)?.id ?? eligible[0]?.id ?? "";
  const device = eligible.find(({ id }) => id === deviceId);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | undefined>();
  const { recents, addRecipient, removeRecipient } = useRecentRecipients();
  const start = useStartChat();

  const digits = toInternationalDigits(phone);
  const isValid = E164_DIGITS.test(digits);

  const close = useCallback(() => {
    setPhone("");
    setError(undefined);
    onClose();
  }, [onClose]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!device || start.isPending) return;
    if (!isValid) {
      setError(t("newChat.invalidPhone"));
      return;
    }
    start.mutate(
      { deviceId: device.id, phone: digits },
      {
        onSuccess: (chat) => {
          addRecipient(phone);
          onStarted(chat);
          close();
        },
        // What the API says about this number (not on WhatsApp, a device
        // gone) belongs under the field; anything else is a toast.
        onError: (failure) =>
          failure instanceof AppError &&
          failure.statusCode < 500 &&
          failure.statusCode !== 429
            ? setError(failure.message)
            : showError(failure),
      },
    );
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={close}
      title={t("newChat.title")}
      primaryActionLabel={t("newChat.submit")}
      onPrimaryAction={() => submit()}
      isPrimaryLoading={start.isPending}
      isPrimaryDisabled={!device}
    >
      {eligible.length === 0 ? (
        <Notice tone="info">{t("newChat.noDevice")}</Notice>
      ) : (
        <form onSubmit={submit} noValidate data-cy="new-chat-form">
          <Stack gap="4">
            <SelectField
              label={t("newChat.device")}
              value={deviceId}
              onChange={setChosenId}
              options={eligible.map(({ id, name }) => ({
                value: id,
                label: name,
              }))}
              data-cy="new-chat-device"
            />
            <Stack gap="1.5">
              <RecipientNumberField
                label={t("newChat.phone")}
                placeholder={t("newChat.phonePlaceholder")}
                value={phone}
                onChange={(value) => {
                  setError(undefined);
                  setPhone(maskPhone(value));
                }}
                error={error}
                inputMode="tel"
                textStyle="mono"
                recents={recents}
                onSelectRecent={(value) => setPhone(maskPhone(value))}
                onRemoveRecent={removeRecipient}
                onCommit={() => undefined}
                data-cy="new-chat-phone"
              />
              {isValid ? (
                <Text role="status" textStyle="caption" color="text.muted">
                  {t("newChat.finalPhone", { phone: formatFullPhone(digits) })}
                </Text>
              ) : null}
            </Stack>
            {device?.type === "WHATSAPP_OFFICIAL" ? (
              <Text textStyle="caption" color="text.muted">
                {t("newChat.officialHint")}
              </Text>
            ) : null}
            {/* Enter submits, as the footer's button does. */}
            <button type="submit" hidden aria-hidden tabIndex={-1} />
          </Stack>
        </form>
      )}
    </AppModal>
  );
}
