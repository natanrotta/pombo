import type { ValidationSchema } from "@/shared/hooks/useFormState";
import type { DeviceType } from "@pingo/shared-types";
import { toInternationalDigits, unformatPhone } from "@/shared/utils/phone";
import { DEVICE_CAPABILITIES } from "@/modules/devices";
import type { OfficialMedia, OfficialMessageContent } from "@/modules/official";
import { toTemplateContent, type FilledTemplate } from "@/modules/templates";
import type { SandboxMessageType } from "@/modules/messaging/domain/entities/Message";
import type { SendMessageArgs } from "@/modules/messaging/presentation/hooks/useSendMessage";

/** Burst ceiling — enough to watch the queue drain with pacing, without letting
 *  a stray value fire hundreds of real WhatsApp sends. */
export const MAX_BURST = 20;

export type MediaMessageType = "image" | "audio" | "video" | "document";

const MEDIA_TYPES: ReadonlySet<SandboxMessageType> = new Set<MediaMessageType>([
  "image",
  "audio",
  "video",
  "document",
]);

export const isMediaType = (
  type: SandboxMessageType,
): type is MediaMessageType => MEDIA_TYPES.has(type);

/** Enough digits to be a phone: an area code and a number. */
export const isPhone = (value: string): boolean =>
  unformatPhone(value).length >= 10;

export const clampCount = (value: number): number =>
  Math.max(1, Math.min(MAX_BURST, Math.round(value) || 1));

export type SandboxForm = {
  deviceId: string;
  /** Always the one of `deviceId`. */
  deviceType: DeviceType;
  messageType: SandboxMessageType;
  phone: string;
  /** Group recipient JID (`<id>@g.us`) — active only for the "group" type. */
  groupJid: string;
  text: string;
  /** Shared across the four media types (only one is active at a time). */
  mediaUrl: string;
  caption: string;
  fileName: string;
  /** The uploaded file, for the devices that take files this way. */
  media: OfficialMedia | null;
  template: FilledTemplate | null;
  /** How many messages to enqueue in one send — the burst that exercises the
   *  drain's humanized pacing (typing + jitter + long pauses). */
  count: number;
};

/** Files are uploaded instead of linked. */
export const uploadsMedia = ({
  deviceType,
}: Pick<SandboxForm, "deviceType">): boolean =>
  DEVICE_CAPABILITIES[deviceType].uploadsMedia;

/** The fields that belong to one message type; reset (via the initial form)
 *  on every type switch so a stale value can never ride along on a send. */
const EMPTY_TYPE_FIELDS = {
  groupJid: "",
  text: "",
  mediaUrl: "",
  caption: "",
  fileName: "",
  media: null,
  template: null,
} satisfies Partial<SandboxForm>;

export const INITIAL_SANDBOX_FORM: SandboxForm = {
  deviceId: "",
  deviceType: "WHATSAPP",
  messageType: "text",
  phone: "",
  count: 1,
  ...EMPTY_TYPE_FIELDS,
};

/** Error code set on `phone` when the API says the number isn't on WhatsApp. */
export const PHONE_NOT_ON_WHATSAPP = "notOnWhatsApp";

export const sandboxValidators: ValidationSchema<SandboxForm> = {
  deviceId: (value) => (value ? null : "required"),
  // A group send has no phone (it targets `groupJid`).
  phone: (value, form) =>
    form.messageType === "group" || isPhone(value) ? null : "invalid",
  groupJid: (value, form) =>
    form.messageType !== "group" || value ? null : "required",
  text: (value, form) =>
    (form.messageType !== "text" && form.messageType !== "group") ||
    value.trim()
      ? null
      : "required",
  mediaUrl: (value, form) =>
    !isMediaType(form.messageType) || uploadsMedia(form) || value.trim()
      ? null
      : "required",
  media: (value, form) =>
    !isMediaType(form.messageType) || !uploadsMedia(form) || value
      ? null
      : "required",
  template: (value, form) =>
    form.messageType !== "template" || value ? null : "required",
  count: (value) => (value >= 1 && value <= MAX_BURST ? null : "invalid"),
};

/** In a burst, so that the messages can be told apart and their typing time
 *  varies. */
const burstText = (text: string, index: number, total: number): string =>
  text.trim() + (total > 1 ? ` (${index}/${total})` : "");

/**
 * Send args, for an unofficial device, of message `index` of a burst of `total`. Text and group sends get
 * an `(i/N)` suffix in a real burst, so the messages are distinguishable AND
 * their typing windows vary by length; media payloads ride unchanged.
 */
export function buildSendArgs(
  form: SandboxForm,
  index: number,
  total: number,
): SendMessageArgs | null {
  const { deviceId } = form;
  const phone = unformatPhone(form.phone);
  const caption = form.caption.trim() || undefined;
  const text = burstText(form.text, index, total);
  const media = form.mediaUrl.trim();

  switch (form.messageType) {
    case "text":
      return { deviceId, type: "text", input: { phone, text } };
    case "group":
      return { deviceId, type: "group", input: { groupJid: form.groupJid, text } };
    case "image":
      return { deviceId, type: "image", input: { phone, image: media, caption } };
    case "audio":
      return { deviceId, type: "audio", input: { phone, audio: media } };
    case "video":
      return { deviceId, type: "video", input: { phone, video: media, caption } };
    case "document":
      return {
        deviceId,
        type: "document",
        input: {
          phone,
          document: media,
          fileName: form.fileName.trim() || undefined,
          caption,
        },
      };
    case "template":
      return null;
  }
}

/** The same for an official device. `null` when the form is not complete, or is
 *  of a type that these devices do not send: the validation refused it. */
export function buildOfficialContent(
  form: SandboxForm,
  index: number,
  total: number,
): OfficialMessageContent | null {
  const { messageType, media, template } = form;
  const text = form.caption.trim();
  const caption = text ? { caption: text } : {};

  switch (messageType) {
    case "text":
      return { type: "text", text: burstText(form.text, index, total) };
    case "template":
      return template && toTemplateContent(template);
    case "image":
      return (
        media && {
          type: "image",
          media: { mediaId: media.mediaId },
          ...caption,
        }
      );
    case "audio":
      return media && { type: "audio", media: { mediaId: media.mediaId } };
    case "document":
      return (
        media && {
          type: "document",
          media: { mediaId: media.mediaId },
          fileName: form.fileName.trim() || media.fileName,
          ...caption,
        }
      );
    case "video":
    case "group":
      return null;
  }
}

/** Meta does not complete a number: without its country, it is another one. */
export const officialPhone = (form: SandboxForm): string =>
  toInternationalDigits(form.phone);
