import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatPhoneDisplay } from "@/shared/utils/phone";
import type { Device } from "@/modules/devices";
import type {
  SandboxMessageType,
  SendMessageResult,
} from "@/modules/messaging/domain/entities/Message";
import { useSendMessage } from "@/modules/messaging/presentation/hooks/useSendMessage";
import { useRecentRecipients } from "@/modules/messaging/presentation/hooks/useRecentRecipients";
import {
  firstReadyContent,
  READY_MESSAGES,
  readyContent,
  type ReadyMessageId,
} from "@/modules/messaging/presentation/utils/readyMessages";
import {
  INITIAL_SANDBOX_FORM,
  PHONE_NOT_ON_WHATSAPP,
  SANDBOX_MESSAGE_TYPES,
  buildSendArgs,
  isPhone,
  sandboxValidators,
  type SandboxForm,
} from "@/modules/messaging/presentation/utils/sandboxForm";

/**
 * State and actions of the Sandbox compose card: the form, the device/type
 * options, the burst send and the in-memory queue of its results (each queue
 * row polls its own status).
 */
export function useSandboxComposer(connectedDevices: Device[]) {
  const { t } = useTranslation("sandbox");
  const { showSuccess } = useNotify();
  const { mutateAsync: send } = useSendMessage();
  const { recents, addRecipient, removeRecipient } = useRecentRecipients();

  const [sends, setSends] = useState<SendMessageResult[]>([]);
  const [isSending, setIsSending] = useState(false);

  const form = useFormState<SandboxForm>(
    {
      ...INITIAL_SANDBOX_FORM,
      ...firstReadyContent(INITIAL_SANDBOX_FORM.messageType, t),
    },
    sandboxValidators,
  );
  const { formData, errors, setField, setError, reset, validate } = form;

  // Default to the first connected device once the list lands, and re-pick if
  // the selected one drops off the connected set.
  const firstConnectedId = connectedDevices[0]?.id;
  const selectedIsConnected = connectedDevices.some(
    (device) => device.id === formData.deviceId,
  );
  useEffect(() => {
    if (!selectedIsConnected && firstConnectedId) {
      setField("deviceId", firstConnectedId);
    }
  }, [selectedIsConnected, firstConnectedId, setField]);

  const deviceOptions = useMemo(
    () =>
      connectedDevices.map((device) => ({
        value: device.id,
        label: device.identifier
          ? `${device.name} · ${formatPhoneDisplay(device.identifier)}`
          : device.name,
      })),
    [connectedDevices],
  );

  const typeOptions = useMemo(
    () =>
      SANDBOX_MESSAGE_TYPES.map((value) => ({
        value,
        label: t(`type.${value}`),
      })),
    [t],
  );

  // Keeps device, phone and count; the content becomes the type's first ready
  // message.
  const { deviceId, phone, count, messageType } = formData;
  const handleTypeChange = useCallback(
    (value: string) => {
      // Only offered values reach here (the select's options).
      const nextType = value as SandboxMessageType;
      reset({
        ...INITIAL_SANDBOX_FORM,
        deviceId,
        phone,
        count,
        messageType: nextType,
        ...firstReadyContent(nextType, t),
      });
    },
    [reset, deviceId, phone, count, t],
  );

  const readyOptions = useMemo(
    () =>
      READY_MESSAGES[messageType].map((id) => ({
        id,
        label: t(`ready.names.${id}`),
        content: readyContent(messageType, id, t),
      })),
    [messageType, t],
  );
  // None after the content was edited: what will be sent is no longer it.
  const selectedReadyId =
    readyOptions.find(
      ({ content }) =>
        content.text === formData.text &&
        content.mediaUrl === formData.mediaUrl &&
        content.caption === formData.caption &&
        content.fileName === formData.fileName,
    )?.id ?? null;

  const applyReadyMessage = useCallback(
    (id: ReadyMessageId) => {
      const content = readyContent(messageType, id, t);
      setField("text", content.text);
      setField("mediaUrl", content.mediaUrl);
      setField("caption", content.caption);
      setField("fileName", content.fileName);
    },
    [messageType, setField, t],
  );

  /** Remembers the typed number before any send, so that leaving the page or a
   *  failed send does not lose it. */
  const rememberPhone = useCallback(() => {
    if (isPhone(phone)) addRecipient(phone);
  }, [phone, addRecipient]);

  /** Empties the queue panel without touching the composed message. */
  const clearSends = useCallback(() => setSends([]), []);

  const handleReset = useCallback(() => {
    reset({
      ...INITIAL_SANDBOX_FORM,
      deviceId,
      ...firstReadyContent(INITIAL_SANDBOX_FORM.messageType, t),
    });
    setSends([]);
  }, [reset, deviceId, t]);

  // Enqueue the burst SEQUENTIALLY, revealing each row as it lands so the queue
  // grows live. Abort on the first failure: every message targets the same
  // device/recipient, so a failure (offline, not on WhatsApp) repeats — one
  // toast (the mutation's onError) beats N. The drain does the real pacing.
  const handleSend = useCallback(async () => {
    if (!validate()) return;
    const total = formData.count;
    setSends([]);
    setIsSending(true);
    const collected: SendMessageResult[] = [];
    try {
      for (let index = 1; index <= total; index++) {
        collected.push(await send(buildSendArgs(formData, index, total)));
        setSends([...collected]);
      }
    } catch (error) {
      // Already toasted by the mutation; also pin the rejected recipient on
      // its field. Rows enqueued so far stay observable.
      if (
        formData.messageType !== "group" &&
        error instanceof AppError &&
        error.code === ErrorCodes.NUMBER_NOT_ON_WHATSAPP
      ) {
        setError("phone", PHONE_NOT_ON_WHATSAPP);
      }
    } finally {
      setIsSending(false);
    }
    if (collected.length > 0) {
      // Recents are phone-keyed — a group send has no phone to remember.
      if (formData.messageType !== "group") addRecipient(formData.phone);
      showSuccess(t("success", { total: collected.length }));
    }
  }, [validate, formData, send, setError, addRecipient, showSuccess, t]);

  return {
    formData,
    errors,
    setField,
    deviceOptions,
    typeOptions,
    recents,
    removeRecipient,
    rememberPhone,
    readyOptions,
    selectedReadyId,
    applyReadyMessage,
    sends,
    isSending,
    handleTypeChange,
    handleReset,
    handleSend,
    clearSends,
  };
}

export type SandboxComposerState = ReturnType<typeof useSandboxComposer>;
