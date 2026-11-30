import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import { formatFullPhone, maskPhone, maskPhoneBr } from "@/shared/utils/phone";
import { DEVICE_CAPABILITIES, type Device } from "@/modules/devices";
import type { SandboxMessageType } from "@/modules/messaging/domain/entities/Message";
import { useSandboxSends } from "@/modules/messaging/presentation/hooks/useSandboxSends";
import type { UnconfirmedSend } from "@/modules/messaging/presentation/utils/sandboxRows";
import { useSendMessage } from "@/modules/messaging/presentation/hooks/useSendMessage";
import { useRecentRecipients } from "@/modules/messaging/presentation/hooks/useRecentRecipients";
import {
  firstReadyContent,
  readyContent,
  readyMessagesOf,
  type ReadyMessageId,
} from "@/modules/messaging/presentation/utils/readyMessages";
import {
  INITIAL_SANDBOX_FORM,
  PHONE_NOT_ON_WHATSAPP,
  buildOfficialRequest,
  buildSendArgs,
  burstOf,
  findResume,
  hasPhone,
  officialPhone,
  sandboxValidators,
  uploadsMedia,
  type SandboxForm,
} from "@/modules/messaging/presentation/utils/sandboxForm";

/**
 * State and actions of the Sandbox compose card: the form, the device/type
 * options, the burst send and the in-memory queue of its results (each queue
 * row polls its own status).
 */
export function useSandboxComposer(sendableDevices: Device[]) {
  const { t } = useTranslation("sandbox");
  const { showSuccess } = useNotify();
  const { t: tc } = useTranslation("common");
  const { mutateAsync: send } = useSendMessage();
  const { recents, addRecipient, removeRecipient } = useRecentRecipients();

  const { sends, putSend, clearSends, removeSend, deliverOfficial } =
    useSandboxSends();
  const [isSending, setIsSending] = useState(false);

  const form = useFormState<SandboxForm>(
    {
      ...INITIAL_SANDBOX_FORM,
      ...firstReadyContent(INITIAL_SANDBOX_FORM.messageType, t),
    },
    sandboxValidators,
  );
  const { formData, errors, setField, setError, reset, validate } = form;

  const { deviceId, deviceType, phone, count, messageType } = formData;

  /** Keeps what the new device can also send. A file or a template belongs to
   *  one account, so those always start again. */
  const chooseDevice = useCallback(
    (device: Pick<Device, "id" | "type">) => {
      const { sendTypes, uploadsMedia: uploads } =
        DEVICE_CAPABILITIES[device.type];
      if (device.type === formData.deviceType) {
        reset({
          ...formData,
          deviceId: device.id,
          media: null,
          template: null,
        });
        return;
      }
      const nextType = sendTypes.includes(formData.messageType)
        ? formData.messageType
        : "text";
      reset({
        ...INITIAL_SANDBOX_FORM,
        deviceId: device.id,
        deviceType: device.type,
        phone: formData.phone,
        count: formData.count,
        messageType: nextType,
        ...firstReadyContent(nextType, t, uploads),
      });
    },
    [reset, formData, t],
  );
  const handleDeviceChange = useCallback(
    (id: string) => {
      const device = sendableDevices.find((candidate) => candidate.id === id);
      if (device) chooseDevice(device);
    },
    [sendableDevices, chooseDevice],
  );

  // Default to the first device once the list lands, and re-pick if the
  // selected one cannot send any more.
  const firstDevice = sendableDevices[0];
  const isSelectedSendable = sendableDevices.some(({ id }) => id === deviceId);
  useEffect(() => {
    if (!isSelectedSendable && firstDevice) chooseDevice(firstDevice);
  }, [isSelectedSendable, firstDevice, chooseDevice]);

  const deviceOptions = useMemo(
    () =>
      sendableDevices.map((device) => ({
        value: device.id,
        label: [
          device.name,
          ...(device.identifier ? [formatFullPhone(device.identifier)] : []),
          // Nothing to tell apart when there is only one type.
          ...(device.type === "WHATSAPP_OFFICIAL"
            ? [tc(`deviceType.${device.type}`)]
            : []),
        ].join(" · "),
      })),
    [sendableDevices, tc],
  );

  const typeOptions = useMemo(
    () =>
      DEVICE_CAPABILITIES[deviceType].sendTypes.map((value) => ({
        value,
        label: t(`type.${value}`),
      })),
    [deviceType, t],
  );

  // Keeps device, phone and count; the content becomes the type's first ready
  // message.
  const uploads = uploadsMedia(formData);
  const needsCountry = DEVICE_CAPABILITIES[deviceType].needsCountryCode;
  const handleTypeChange = useCallback(
    (value: string) => {
      // Only offered values reach here (the select's options).
      const nextType = value as SandboxMessageType;
      reset({
        ...INITIAL_SANDBOX_FORM,
        deviceId,
        deviceType,
        phone,
        count,
        messageType: nextType,
        ...firstReadyContent(nextType, t, uploads),
      });
    },
    [reset, deviceId, deviceType, uploads, phone, count, t],
  );

  const readyOptions = useMemo(
    () =>
      readyMessagesOf(messageType, uploads).map((id) => ({
        id,
        label: t(`ready.names.${id}`),
        content: readyContent(messageType, id, t),
      })),
    [messageType, uploads, t],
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
    if (hasPhone({ deviceType, phone })) addRecipient(phone);
  }, [deviceType, phone, addRecipient]);

  const handleReset = useCallback(() => {
    reset({
      ...INITIAL_SANDBOX_FORM,
      deviceId,
      deviceType,
      ...firstReadyContent(INITIAL_SANDBOX_FORM.messageType, t),
    });
    clearSends();
  }, [reset, deviceId, deviceType, t, clearSends]);

  /** Whether there was something to send. */
  const sendOne = useCallback(
    async (index: number, total: number): Promise<boolean> => {
      if (deviceType === "WHATSAPP_OFFICIAL") {
        const content = buildOfficialRequest(formData, index, total);
        if (!content) return false;
        const request = { ...content, idempotencyKey: newIdempotencyKey() };
        const place = { burst: burstOf(formData), index };
        await deliverOfficial({ request, place }, false);
        return true;
      }
      const args = buildSendArgs(formData, index, total);
      if (!args) return false;
      const { messageId, status } = await send(args);
      putSend(messageId, { messageId, status, deviceType });
      return true;
    },
    [formData, deviceType, send, putSend, deliverOfficial],
  );

  /** Repeats a send with no answer, as it was. It cannot send it twice. */
  const checkSend = useCallback(
    async (unconfirmed: UnconfirmedSend) => {
      setIsSending(true);
      try {
        await deliverOfficial(unconfirmed, true);
      } catch {
        // Already toasted by the mutation, and its row says what is known.
      } finally {
        setIsSending(false);
      }
    },
    [deliverOfficial],
  );

  /** Gives up on a send with no answer. Not while it may be running. */
  const dismissSend = useCallback(
    (key: string) => {
      if (!isSending) removeSend(key);
    },
    [isSending, removeSend],
  );

  // Enqueue the burst SEQUENTIALLY, revealing each row as it lands so the queue
  // grows live. Abort on the first failure: every message targets the same
  // device/recipient, so a failure (offline, not on WhatsApp) repeats — one
  // toast (the mutation's onError) beats N. The drain does the real pacing.
  // An official one goes on from where it stopped, without sending again what
  // was sent.
  const handleSend = useCallback(async () => {
    if (!validate()) return;
    const total = formData.count;
    const resume = findResume(sends, formData);
    const burst = burstOf(formData);
    // Also when only the count changed: the rest of that burst is over.
    if (!resume || (resume.unknown && resume.unknown.place.burst !== burst)) {
      clearSends();
    }
    setIsSending(true);
    let queued = 0;
    try {
      for (let index = resume?.index ?? 1; index <= total; index++) {
        if (resume?.unknown && index === resume.index) {
          const { request } = resume.unknown;
          await deliverOfficial({ request, place: { burst, index } }, true);
        } else if (!(await sendOne(index, total))) break;
        queued++;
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
    if (queued > 0) {
      // Recents are phone-keyed — a group send has no phone to remember.
      if (formData.messageType !== "group") addRecipient(formData.phone);
      showSuccess(t("success", { total: queued }));
    }
  }, [
    validate,
    sends,
    formData,
    clearSends,
    deliverOfficial,
    sendOne,
    setError,
    addRecipient,
    showSuccess,
    t,
  ]);

  return {
    formData,
    errors,
    setField,
    deviceOptions,
    handleDeviceChange,
    maskPhone: needsCountry ? maskPhone : maskPhoneBr,
    /** Exactly where it goes, empty until there is a number. `null` when
     *  WhatsApp itself finds the number, and the code is optional. */
    finalPhone: !needsCountry
      ? null
      : hasPhone(formData)
        ? formatFullPhone(officialPhone(formData))
        : "",
    typeOptions,
    recents,
    removeRecipient,
    rememberPhone,
    uploadsMedia: uploads,
    readyOptions,
    selectedReadyId,
    applyReadyMessage,
    sends,
    isSending,
    handleTypeChange,
    handleReset,
    handleSend,
    checkSend,
    dismissSend,
    clearSends,
  };
}

export type SandboxComposerState = ReturnType<typeof useSandboxComposer>;
