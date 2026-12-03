import {
  CHANNEL_CAPABILITIES,
  INSTAGRAM_INTERACTIVE_LIMITS,
  INSTAGRAM_TEXT_MAX_BYTES,
  INTERACTIVE_LIMITS,
  OFFICIAL_CAPTION_MAX,
  OFFICIAL_TEXT_MAX,
  REPLY_BUTTONS_MAX,
  type DeviceType,
} from "@pingo/shared-types";
import type { ValidationSchema } from "@/shared/hooks/useFormState";
import { toInternationalDigits, unformatPhone } from "@/shared/utils/phone";
import type { FilledTemplate } from "@/modules/templates";
import type {
  ChannelMessageRequest,
  ChannelRecipient,
  SandboxSendType,
  UploadedMedia,
} from "@/modules/messaging/domain/entities/Message";
import { mediaRuleOf } from "@/modules/messaging/presentation/utils/channelFile";

/** Enough to watch the queue drain with the pacing of a person, without
 *  letting a stray value fire dozens of real sends. */
export const MAX_BURST = 10;

/** The types the Sandbox offers on a channel, in its order. */
export const sandboxTypesOf = (channel: DeviceType): SandboxSendType[] =>
  CHANNEL_CAPABILITIES[channel].send.filter(
    (type): type is SandboxSendType => type !== "reaction",
  );

/** A send of this type carries a file. */
export const takesFile = (type: SandboxSendType, channel: DeviceType) =>
  mediaRuleOf(type, channel) !== null;

/** Instagram takes no caption with a file. Neither an audio nor a sticker has
 *  one anywhere. */
export const takesCaption = (type: SandboxSendType, channel: DeviceType) =>
  channel !== "INSTAGRAM" &&
  (type === "image" ||
    type === "video" ||
    type === "gif" ||
    type === "document");

/** Instagram's quick replies and button template have neither. */
export const takesFrame = (channel: DeviceType) => channel !== "INSTAGRAM";

/** Who a Sandbox send goes to: a phone, a group (WhatsApp by QR code), or a
 *  conversation that already exists (Instagram, which has no phone). */
export type RecipientMode = "phone" | "group" | "chat";

export const recipientModesOf = (channel: DeviceType): RecipientMode[] =>
  channel === "INSTAGRAM"
    ? ["chat"]
    : CHANNEL_CAPABILITIES[channel].groups
      ? ["phone", "group"]
      : ["phone"];

export type SandboxForm = {
  channel: DeviceType;
  type: SandboxSendType;
  recipientMode: RecipientMode;
  phone: string;
  groupJid: string;
  chatId: string;
  /** The text, or the body of buttons, a list and a link button. */
  text: string;
  caption: string;
  fileName: string;
  latitude: string;
  longitude: string;
  placeName: string;
  address: string;
  contactName: string;
  contactPhone: string;
  header: string;
  footer: string;
  /** One button, or one option of a list, per line. */
  options: string;
  /** The label of the button that opens a list or a link. */
  buttonText: string;
  sectionTitle: string;
  url: string;
  template: FilledTemplate | null;
  count: number;
};

/** What belongs to one type: cleared when the type changes, so that nothing
 *  of the previous one rides along. */
const EMPTY_CONTENT = {
  text: "",
  caption: "",
  fileName: "",
  latitude: "",
  longitude: "",
  placeName: "",
  address: "",
  contactName: "",
  contactPhone: "",
  header: "",
  footer: "",
  options: "",
  buttonText: "",
  sectionTitle: "",
  url: "",
  template: null,
} satisfies Partial<SandboxForm>;

export const initialSandboxForm = (channel: DeviceType): SandboxForm => ({
  channel,
  type: "text",
  recipientMode: recipientModesOf(channel)[0],
  phone: "",
  groupJid: "",
  chatId: "",
  count: 1,
  ...EMPTY_CONTENT,
});

/** Another type: the recipient and the count stay. */
export const withType = (
  form: SandboxForm,
  type: SandboxSendType,
): SandboxForm => ({ ...form, ...EMPTY_CONTENT, type });

export const clampCount = (value: number): number =>
  Math.max(1, Math.min(MAX_BURST, Math.round(value) || 1));

/** In a burst, so that the messages can be told apart and their typing time
 *  varies. */
export const burstText = (text: string, index: number, total: number) =>
  text.trim() + (total > 1 ? ` (${index}/${total})` : "");

/** The phone a send goes to, with its country: Meta and the connector do not
 *  guess it. */
export const recipientPhone = (form: Pick<SandboxForm, "phone">): string =>
  toInternationalDigits(form.phone);

const hasPhone = (form: Pick<SandboxForm, "phone">): boolean =>
  /^\d{8,15}$/.test(recipientPhone(form));

/** Instagram counts its text in bytes: an emoji takes four. */
const sizeOf = (text: string, channel: DeviceType): number =>
  channel === "INSTAGRAM" ? new TextEncoder().encode(text).length : text.length;

/** The longest text of a type, on a channel. */
export function textMaxOf(type: SandboxSendType, channel: DeviceType): number {
  if (channel === "INSTAGRAM") {
    return type === "cta_url"
      ? INSTAGRAM_INTERACTIVE_LIMITS.buttonTemplateTextMax
      : INSTAGRAM_TEXT_MAX_BYTES;
  }
  if (type === "buttons" || type === "cta_url") {
    return INTERACTIVE_LIMITS.textMax;
  }
  return type === "list" ? INTERACTIVE_LIMITS.listTextMax : OFFICIAL_TEXT_MAX;
}

const captionMaxOf = (channel: DeviceType): number =>
  channel === "WHATSAPP_OFFICIAL" ? OFFICIAL_CAPTION_MAX : OFFICIAL_TEXT_MAX;

const FILE_NAME_MAX = 240;
const PLACE_MAX = 256;
const ADDRESS_MAX = 512;

/** The options typed, one per line, without the blank ones. */
export const optionsOf = ({ options }: Pick<SandboxForm, "options">) =>
  options
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** How many buttons (or options of a list) a send has, at most. */
export const optionsMaxOf = (
  type: SandboxSendType,
  channel: DeviceType,
): number =>
  type === "list"
    ? INTERACTIVE_LIMITS.rowsMax
    : (REPLY_BUTTONS_MAX[channel] ?? INTERACTIVE_LIMITS.buttonsMax);

const optionTitleMaxOf = (type: SandboxSendType): number =>
  type === "list"
    ? INTERACTIVE_LIMITS.rowTitleMax
    : INTERACTIVE_LIMITS.buttonTitleMax;

const isNumberIn = (value: string, limit: number): boolean => {
  const number = Number(value.trim().replace(",", "."));
  return (
    value.trim() !== "" && Number.isFinite(number) && Math.abs(number) <= limit
  );
};

const coordinate = (value: string): number =>
  Number(value.trim().replace(",", "."));

/** A validation error is its key in `sandbox:errors`, with the limit it names
 *  after a colon: `tooLong:1024` (`errorText`). */
const tooLong = (max: number): string => `tooLong:${max}`;

const longerThan = (
  value: string,
  max: number,
  channel: DeviceType = "WHATSAPP",
): boolean => sizeOf(value.trim(), channel) > max;

const is = (form: SandboxForm, ...types: SandboxSendType[]) =>
  types.includes(form.type);

const isInteractive = (form: SandboxForm) =>
  is(form, "buttons", "list", "cta_url");

/** Each field says what is wrong with it, for the type of the form. */
export const sandboxValidators: ValidationSchema<SandboxForm> = {
  phone: (_value, form) =>
    form.recipientMode !== "phone" || hasPhone(form) ? null : "phoneInvalid",
  groupJid: (value, form) =>
    form.recipientMode !== "group" || value ? null : "groupRequired",
  chatId: (value, form) =>
    form.recipientMode !== "chat" || value ? null : "chatRequired",
  text: (value, form) => {
    if (!is(form, "text") && !isInteractive(form)) return null;
    if (!value.trim()) return "textRequired";
    // The longest suffix of the burst has to fit too.
    const suffix = is(form, "text")
      ? burstText("", form.count, form.count).length
      : 0;
    const max = textMaxOf(form.type, form.channel) - suffix;
    return longerThan(value, max, form.channel) ? tooLong(max) : null;
  },
  caption: (value, form) => {
    const max = captionMaxOf(form.channel);
    return takesCaption(form.type, form.channel) && longerThan(value, max)
      ? tooLong(max)
      : null;
  },
  fileName: (value, form) =>
    is(form, "document") && longerThan(value, FILE_NAME_MAX)
      ? tooLong(FILE_NAME_MAX)
      : null,
  latitude: (value, form) =>
    !is(form, "location") || isNumberIn(value, 90) ? null : "latitudeInvalid",
  longitude: (value, form) =>
    !is(form, "location") || isNumberIn(value, 180) ? null : "longitudeInvalid",
  placeName: (value, form) =>
    is(form, "location") && longerThan(value, PLACE_MAX)
      ? tooLong(PLACE_MAX)
      : null,
  address: (value, form) =>
    is(form, "location") && longerThan(value, ADDRESS_MAX)
      ? tooLong(ADDRESS_MAX)
      : null,
  contactName: (value, form) => {
    if (!is(form, "contacts")) return null;
    if (!value.trim()) return "contactNameRequired";
    return longerThan(value, PLACE_MAX) ? tooLong(PLACE_MAX) : null;
  },
  contactPhone: (value, form) =>
    !is(form, "contacts") || /^\d{8,15}$/.test(unformatPhone(value))
      ? null
      : "phoneInvalid",
  header: (value, form) =>
    isInteractive(form) && longerThan(value, INTERACTIVE_LIMITS.headerMax)
      ? tooLong(INTERACTIVE_LIMITS.headerMax)
      : null,
  footer: (value, form) =>
    isInteractive(form) && longerThan(value, INTERACTIVE_LIMITS.footerMax)
      ? tooLong(INTERACTIVE_LIMITS.footerMax)
      : null,
  options: (_value, form) => {
    if (!is(form, "buttons", "list")) return null;
    const options = optionsOf(form);
    if (options.length === 0) return "optionsRequired";
    const max = optionsMaxOf(form.type, form.channel);
    if (options.length > max) return `optionsTooMany:${max}`;
    const titleMax = optionTitleMaxOf(form.type);
    if (options.some((option) => option.length > titleMax)) {
      return `optionTooLong:${titleMax}`;
    }
    return new Set(options).size === options.length ? null : "optionsRepeated";
  },
  buttonText: (value, form) => {
    if (!is(form, "list", "cta_url")) return null;
    if (!value.trim()) return "buttonTextRequired";
    const max =
      form.channel === "INSTAGRAM"
        ? INSTAGRAM_INTERACTIVE_LIMITS.buttonTemplateTitleMax
        : INTERACTIVE_LIMITS.buttonTextMax;
    return longerThan(value, max) ? tooLong(max) : null;
  },
  sectionTitle: (value, form) => {
    if (!is(form, "list")) return null;
    if (!value.trim()) return "sectionRequired";
    return longerThan(value, INTERACTIVE_LIMITS.sectionTitleMax)
      ? tooLong(INTERACTIVE_LIMITS.sectionTitleMax)
      : null;
  },
  url: (value, form) =>
    !is(form, "cta_url") || /^https:\/\/[^\s/]+\.[^\s]+$/i.test(value.trim())
      ? null
      : "urlInvalid",
  template: (value, form) =>
    !is(form, "template") || value ? null : "templateRequired",
  count: (value) =>
    value >= 1 && value <= MAX_BURST ? null : `countInvalid:${MAX_BURST}`,
};

/** Who the send goes to. */
export function buildRecipient(form: SandboxForm): ChannelRecipient {
  switch (form.recipientMode) {
    case "chat":
      return { chatId: form.chatId };
    case "group":
      return { chatJid: form.groupJid };
    case "phone":
      return { phone: recipientPhone(form) };
  }
}

const optional = (value: string): string | undefined =>
  value.trim() || undefined;

/** The frame of buttons and of a link button, where the channel has one. */
const frameOf = (form: SandboxForm) =>
  takesFrame(form.channel)
    ? { header: optional(form.header), footer: optional(form.footer) }
    : {};

/** An option's id, which the person's choice comes back with. */
const optionId = (index: number) => `opcao_${index + 1}`;

/** The file a send of this form still needs; `null` when it has it, or
 *  takes none. The upload is not a field of the form: it lives with its file. */
export const fileError = (
  form: Pick<SandboxForm, "type" | "channel">,
  media: UploadedMedia | null,
): string | null =>
  takesFile(form.type, form.channel) && !media ? "fileRequired" : null;

/**
 * Message `index` of a burst of `total`. A text gets `(i/N)` in a real burst,
 * so the messages can be told apart and their typing time varies. `null` for
 * a template (it has its own route) or a form without its file: the
 * validation refused it.
 */
export function buildMessage(
  form: SandboxForm,
  upload: UploadedMedia | null,
  index: number,
  total: number,
): ChannelMessageRequest | null {
  const media = upload && { id: upload.id };
  const caption = takesCaption(form.type, form.channel)
    ? optional(form.caption)
    : undefined;

  switch (form.type) {
    case "text":
      return { type: "text", text: burstText(form.text, index, total) };
    case "image":
    case "video":
    case "gif":
      return media && { type: form.type, media, caption };
    case "audio":
    case "sticker":
      return media && { type: form.type, media };
    case "document":
      return (
        media && {
          type: "document",
          media,
          fileName: optional(form.fileName),
          caption,
        }
      );
    case "location":
      return {
        type: "location",
        location: {
          latitude: coordinate(form.latitude),
          longitude: coordinate(form.longitude),
          name: optional(form.placeName),
          address: optional(form.address),
        },
      };
    case "contacts":
      return {
        type: "contacts",
        contacts: [
          {
            name: form.contactName.trim(),
            phones: [unformatPhone(form.contactPhone)],
          },
        ],
      };
    case "buttons":
      return {
        type: "buttons",
        text: form.text.trim(),
        ...frameOf(form),
        buttons: optionsOf(form).map((title, i) => ({
          id: optionId(i),
          title,
        })),
      };
    case "list":
      return {
        type: "list",
        text: form.text.trim(),
        ...frameOf(form),
        buttonText: form.buttonText.trim(),
        sections: [
          {
            title: form.sectionTitle.trim(),
            rows: optionsOf(form).map((title, i) => ({
              id: optionId(i),
              title,
            })),
          },
        ],
      };
    case "cta_url":
      return {
        type: "cta_url",
        text: form.text.trim(),
        ...frameOf(form),
        buttonText: form.buttonText.trim(),
        url: form.url.trim(),
      };
    case "heart":
      return { type: "heart" };
    case "template":
      return null;
  }
}
