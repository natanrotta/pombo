import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorCodes, type MessageErrorDTO } from "@pingo/shared-types";
import { AppError, retryAfterSeconds } from "@/core/errors/AppError";
import { useFormState } from "@/shared/hooks/useFormState";
import { newIdempotencyKey } from "@/shared/utils/idempotencyKey";
import { canSendNow, type Device } from "@/modules/devices";
import { failedSendOf, hadNoAnswer, provesNotSent } from "@/modules/official";
import { toTemplateContent } from "@/modules/templates";
import type {
  MessageStatus,
  SandboxSendType,
  UploadedMedia,
} from "@/modules/messaging/domain/entities/Message";
import { useChannelFile } from "@/modules/messaging/presentation/hooks/useChannelFile";
import {
  useChannelSend,
  type ChannelSendArgs,
} from "@/modules/messaging/presentation/hooks/useChannelSend";
import {
  buildMessage,
  buildRecipient,
  fileError,
  initialSandboxForm,
  recipientPhone,
  sandboxTypesOf,
  sandboxValidators,
  withType,
  type RecipientMode,
  type SandboxForm,
} from "@/modules/messaging/presentation/utils/sandboxForm";
import {
  previewOf,
  templatePreviewOf,
  type PreviewContent,
} from "@/modules/messaging/presentation/utils/sandboxPreview";

/** A send on the preview: what it looks like, and the id to follow it by. */
export interface SandboxItem {
  /** Its idempotency key. */
  key: string;
  /** Empty while it had no answer: there is nothing to follow yet. */
  messageId: string;
  /** No answer came: it may have been sent. The next Send with the same
   *  content asks again with the same key, so it never goes out twice. */
  isUnanswered?: boolean;
  /** What the send answered; the poll has the rest. */
  status: MessageStatus;
  /** Why Meta did not take it, as the send's own answer said. */
  error?: MessageErrorDTO;
  preview: PreviewContent;
  /** The chosen file in this browser. */
  mediaSrc?: string;
  sentAt: string;
}

/** Why the API refused the last send. */
export interface SandboxRefusal {
  code: string;
  /** Already in the person's language. */
  message: string;
}

/** A 429 with no `Retry-After`: the dashboard's limit counts by the minute. */
const DEFAULT_WAIT_S = 60;
/** The preview keeps the newest sends; the older ones are no longer followed. */
export const MAX_PREVIEW_ITEMS = 20;

/** A send that had no answer, kept to be asked again with the same key. */
interface Unanswered {
  args: ChannelSendArgs;
  /** Its content, without the key: the same content is the same send. */
  request: string;
  index: number;
  total: number;
}

const requestOf = ({ idempotencyKey: _key, ...request }: ChannelSendArgs) =>
  JSON.stringify(request);

/** Only a rate limit waits: a 429 that is a limit of the account (new
 *  contacts, outreach paused, the upload quota) only says why. */
const waitOf = (error: unknown): number | null => {
  const seconds = retryAfterSeconds(error);
  if (seconds !== null) return seconds;
  return error instanceof AppError && error.code === ErrorCodes.RATE_LIMIT
    ? DEFAULT_WAIT_S
    : null;
};

const withItem = (items: SandboxItem[], item: SandboxItem): SandboxItem[] => {
  const at = items.findIndex(({ key }) => key === item.key);
  const next =
    at === -1
      ? [...items, item]
      : items.map((old, i) => (i === at ? item : old));
  return next.slice(-MAX_PREVIEW_ITEMS);
};

const TEXT_PRESET = "greeting";

/**
 * The Sandbox of one device: the form, its file, the burst of sends, the
 * preview's list, why the API refused, and how long a rate limit lasts.
 */
export function useSandbox(
  device: Pick<Device, "id" | "type" | "status">,
  /** The type it opens on, when the channel sends it (a link chose it). */
  initialType?: SandboxSendType,
) {
  const { t } = useTranslation("sandbox");
  const channel = device.type;
  const { mutateAsync: send } = useChannelSend();

  const form = useFormState<SandboxForm>(
    initialType && initialType !== "text"
      ? withType(initialSandboxForm(channel), initialType)
      : {
          ...initialSandboxForm(channel),
          text: t(`presets.texts.${TEXT_PRESET}`),
        },
    sandboxValidators,
  );
  const { formData, setField, setError, reset, validate } = form;

  const [isFileMissing, setFileMissing] = useState(false);
  const handleMedia = useCallback((media: UploadedMedia | null) => {
    if (media) setFileMissing(false);
  }, []);
  const file = useChannelFile(formData.type, channel, handleMedia);

  const [items, setItems] = useState<SandboxItem[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [refusal, setRefusal] = useState<SandboxRefusal | null>(null);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  // The send that had no answer; a ref too, so the next submit reads it now.
  const unansweredRef = useRef<Unanswered | null>(null);
  const [hasUnanswered, setHasUnanswered] = useState(false);
  const keepUnanswered = useCallback((unanswered: Unanswered | null) => {
    unansweredRef.current = unanswered;
    setHasUnanswered(unanswered !== null);
  }, []);
  // A burst in flight, read before React re-renders: a double submit would
  // start a second burst with keys of its own.
  const isSendingRef = useRef(false);
  // A burst stops when the Sandbox leaves: nobody would see the rest go out.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // One tick a second while a rate limit lasts.
  useEffect(() => {
    if (waitUntil === null) return;
    const tick = () => {
      const left = Math.ceil((waitUntil - Date.now()) / 1000);
      if (left <= 0) {
        setWaitUntil(null);
        setSecondsLeft(0);
        setRefusal((current) =>
          current?.code === ErrorCodes.RATE_LIMIT ? null : current,
        );
        return;
      }
      setSecondsLeft(left);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [waitUntil]);

  const types = useMemo(() => sandboxTypesOf(channel), [channel]);
  const isOnline = canSendNow(device);
  const isRateLimited = waitUntil !== null;

  const { clear: clearFile } = file;
  const changeType = useCallback(
    (type: SandboxSendType) => {
      clearFile();
      setFileMissing(false);
      reset({
        ...withType(formData, type),
        text: type === "text" ? t(`presets.texts.${TEXT_PRESET}`) : "",
      });
    },
    [clearFile, reset, formData, t],
  );

  const changeRecipientMode = useCallback(
    (mode: RecipientMode) => reset({ ...formData, recipientMode: mode }),
    [reset, formData],
  );

  const clearItems = useCallback(() => setItems([]), []);

  /** Message `index` of the burst, or `null` when the form misses it. */
  const argsOf = useCallback(
    (index: number, total: number) => {
      const idempotencyKey = newIdempotencyKey();
      if (formData.type === "template") {
        if (!formData.template) return null;
        const args: ChannelSendArgs = {
          deviceId: device.id,
          idempotencyKey,
          template: {
            to: { phone: recipientPhone(formData) },
            message: toTemplateContent(formData.template),
          },
        };
        return { args, preview: templatePreviewOf(formData.template) };
      }
      const message = buildMessage(formData, file.media, index, total);
      if (!message) return null;
      const args: ChannelSendArgs = {
        deviceId: device.id,
        idempotencyKey,
        input: { to: buildRecipient(formData), message },
      };
      const media = file.media && {
        mimeType: file.media.mimeType,
        fileName: file.media.fileName,
        sizeBytes: file.media.sizeBytes,
      };
      return { args, preview: previewOf(message, channel, media) };
    },
    [formData, file.media, device.id, channel],
  );

  /** Says why the API refused, where the person looks. */
  const refuse = useCallback(
    (error: unknown) => {
      const wait = waitOf(error);
      if (wait !== null) setWaitUntil(Date.now() + wait * 1000);
      if (
        error instanceof AppError &&
        error.code === ErrorCodes.NUMBER_NOT_ON_WHATSAPP &&
        formData.recipientMode === "phone"
      ) {
        setError("phone", "phoneNotOnWhatsApp");
      }
      setRefusal(
        error instanceof AppError
          ? { code: error.code, message: error.message }
          : { code: "UNKNOWN_ERROR", message: t("refusal.unknown") },
      );
    },
    [formData.recipientMode, setError, t],
  );

  /**
   * The messages of a burst, from the one that had no answer when the form
   * still asks for it: that one goes again with its own key, and nothing before
   * it is repeated.
   */
  const planOf = useCallback(
    (total: number) => {
      const burst: { args: ChannelSendArgs; preview: PreviewContent }[] = [];
      for (let index = 1; index <= total; index++) {
        const next = argsOf(index, total);
        if (!next) return [];
        burst.push(next);
      }
      const unanswered = unansweredRef.current;
      if (!unanswered) return burst;
      const sameAt = (index: number) =>
        burst[index - 1] !== undefined &&
        requestOf(burst[index - 1]!.args) === unanswered.request;
      const from =
        unanswered.total === total && sameAt(unanswered.index)
          ? unanswered.index
          : burst.findIndex(
              ({ args }) => requestOf(args) === unanswered.request,
            ) + 1;
      if (from === 0) return burst;
      const rest = burst.slice(from - 1);
      rest[0] = { ...rest[0]!, args: unanswered.args };
      return rest;
    },
    [argsOf],
  );

  /**
   * Sends the burst one by one, each with its own key, revealing each bubble
   * as the API takes it. It stops at the first refusal (every message goes to
   * the same recipient, so the next ones would be refused too), at a send that
   * Meta did not take (its bubble shows it failed) and at a send with no
   * answer. The queue does the pacing.
   */
  const handleSend = useCallback(async () => {
    if (isSendingRef.current) return;
    const isValid = validate();
    const missing = fileError(formData, file.media) !== null;
    setFileMissing(missing);
    if (!isValid || missing || !isOnline || isRateLimited) return;

    setRefusal(null);
    isSendingRef.current = true;
    setIsSending(true);
    const total = formData.count;
    try {
      const burst = planOf(total);
      for (const [at, { args, preview }] of burst.entries()) {
        if (!isMountedRef.current) return;
        // Its place in the whole burst, which may go on from the middle.
        const index = total - burst.length + at + 1;
        const unanswered = unansweredRef.current;
        const isAgain = unanswered?.args.idempotencyKey === args.idempotencyKey;
        const base = {
          key: args.idempotencyKey,
          preview,
          mediaSrc: file.src ?? undefined,
          sentAt: new Date().toISOString(),
        };
        try {
          const { messageId, status } = await send(args);
          if (isAgain) keepUnanswered(null);
          setItems((current) =>
            withItem(current, { ...base, messageId, status }),
          );
        } catch (error) {
          const failed = failedSendOf(error);
          if (failed) {
            // Meta did not take it: the API stored it as failed, and its
            // bubble says why (the poll by id has Meta's answer).
            if (isAgain) keepUnanswered(null);
            setItems((current) =>
              withItem(current, {
                ...base,
                messageId: failed.messageId,
                status: "FAILED",
                error: failed.error,
              }),
            );
            return;
          }
          if (!isAgain && hadNoAnswer(error)) {
            keepUnanswered({ args, request: requestOf(args), index, total });
            setItems((current) =>
              withItem(current, {
                ...base,
                messageId: "",
                status: "UNCERTAIN",
                isUnanswered: true,
              }),
            );
            return;
          }
          if (isAgain && provesNotSent(error, true)) {
            // It was never sent: it is not on the phone either.
            keepUnanswered(null);
            setItems((current) =>
              current.filter(({ key }) => key !== args.idempotencyKey),
            );
          }
          if (!hadNoAnswer(error)) refuse(error);
          return;
        }
      }
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
    }
  }, [
    validate,
    formData,
    file.media,
    file.src,
    isOnline,
    isRateLimited,
    planOf,
    send,
    keepUnanswered,
    refuse,
  ]);

  return {
    form,
    file,
    isFileMissing,
    types,
    isOnline,
    isSending,
    isRateLimited,
    secondsLeft,
    refusal,
    hasUnanswered,
    items,
    changeType,
    changeRecipientMode,
    setField,
    clearItems,
    handleSend,
  };
}

export type SandboxState = ReturnType<typeof useSandbox>;
