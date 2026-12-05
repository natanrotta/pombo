import { z } from "zod";
import {
  metaErrorReason,
  type StoredContent,
  type StoredMessageType,
  type StoredReferral,
} from "@pingo/shared-types";
import type { TemplateChange } from "../repository/message-templates-repository.interface";
import type {
  IdentityChange,
  InboundMessage,
  InboundReaction,
  OfficialIdentity,
  StatusUpdate,
  StoredMetaError,
} from "../repository/official-inbox-repository.interface";

/** The webhook fields that Pingo reads, for who sets them up. */
export const WEBHOOK_FIELDS = [
  "messages",
  "message_template_status_update",
  "message_template_quality_update",
  "message_template_components_update",
  "template_category_update",
  "account_update",
  "phone_number_quality_update",
  "phone_number_name_update",
];

const ACCOUNT_FIELDS = new Set([
  "account_alerts",
  "account_review_update",
  "account_update",
  "business_capability_update",
  "phone_number_name_update",
  "phone_number_quality_update",
]);

const MAX_DETAILS = 500;

/** One thing that happened. Each one can be processed, and repeated, alone. */
export type WebhookItem =
  | { kind: "message"; phoneNumberId: string; message: InboundMessage }
  | { kind: "reaction"; phoneNumberId: string; reaction: InboundReaction }
  | { kind: "status"; phoneNumberId: string; update: StatusUpdate }
  | { kind: "identity"; phoneNumberId: string; change: IdentityChange }
  | {
      kind: "template";
      wabaId: string;
      metaTemplateId: string;
      change: TemplateChange;
    }
  /** What is inside a template changed, and Meta does not say everything. */
  | { kind: "template-content"; wabaId: string }
  /** Something about the account or its numbers. */
  | { kind: "account"; wabaId: string }
  /** It should be understood, and it is not. */
  | { kind: "invalid"; field: string };

const id = z.union([z.string(), z.number()]).transform(String);
const text = z.string().nullish();
const seconds = z.coerce
  .number()
  .int()
  .positive()
  .transform((value) => new Date(value * 1000));

const payloadSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(
    z.object({
      id,
      changes: z.array(z.object({ field: z.string(), value: z.unknown() })),
    }),
  ),
});

const contactSchema = z.object({
  wa_id: text,
  user_id: text,
  profile: z.object({ name: text, username: text }).nullish(),
});

const errorsSchema = z
  .array(
    z.object({
      code: z.number().nullish(),
      title: text,
      message: text,
      error_data: z.object({ details: text }).nullish(),
    }),
  )
  .nullish();

const messagesSchema = z.object({
  metadata: z.object({ phone_number_id: id }),
  contacts: z.array(contactSchema).nullish(),
  messages: z.array(z.unknown()).nullish(),
  statuses: z.array(z.unknown()).nullish(),
});

const mediaSchema = z.object({
  mime_type: text,
  caption: text,
  filename: text,
  /** An audio recorded in WhatsApp. */
  voice: z.boolean().nullish(),
  /** A sticker that moves. */
  animated: z.boolean().nullish(),
});

const messageSchema = z.object({
  id: z.string(),
  type: z.string(),
  timestamp: seconds,
  from: text,
  from_user_id: text,
  group_id: text,
  context: z
    .object({
      id: text,
      forwarded: z.boolean().nullish(),
      frequently_forwarded: z.boolean().nullish(),
    })
    .nullish(),
  errors: errorsSchema,
  text: z.object({ body: z.string() }).nullish(),
  image: mediaSchema.nullish(),
  audio: mediaSchema.nullish(),
  video: mediaSchema.nullish(),
  document: mediaSchema.nullish(),
  sticker: mediaSchema.nullish(),
  reaction: z.object({ message_id: z.string(), emoji: text }).nullish(),
  location: z
    .object({
      latitude: z.coerce.number(),
      longitude: z.coerce.number(),
      name: text,
      address: text,
    })
    .nullish(),
  contacts: z
    .array(
      z.object({
        name: z.object({ formatted_name: text }).nullish(),
        phones: z.array(z.object({ phone: text, wa_id: text })).nullish(),
      }),
    )
    .nullish(),
  /** The ad or post that the person clicked to write (click-to-WhatsApp). */
  referral: z
    .object({
      source_type: text,
      source_id: text,
      source_url: text,
      headline: text,
      body: text,
      media_type: text,
      ctwa_clid: text,
    })
    .nullish(),
  /** The quick-reply button of a template. */
  button: z.object({ text: text, payload: text }).nullish(),
  interactive: z
    .object({
      button_reply: z.object({ id: text, title: text }).nullish(),
      list_reply: z.object({ id: text, title: text }).nullish(),
      nfm_reply: z.object({ name: text, body: text }).nullish(),
    })
    .nullish(),
  system: z
    .object({
      type: text,
      body: text,
      wa_id: text,
      user_id: text,
      previous_user_id: text,
    })
    .nullish(),
});

const statusSchema = z.object({
  id: z.string(),
  status: z.string(),
  timestamp: seconds,
  recipient_id: text,
  recipient_user_id: text,
  biz_opaque_callback_data: text,
  errors: errorsSchema,
  pricing: z.object({ category: text, type: text }).nullish(),
});

const templateSchema = z.object({
  message_template_id: id,
  event: text,
  reason: text,
  new_quality_score: text,
  previous_category: text,
  new_category: text,
});

const STATUSES: Record<string, StatusUpdate["status"]> = {
  sent: "SERVER_ACK",
  delivered: "DELIVERY_ACK",
  read: "READ",
  played: "PLAYED",
  failed: "FAILED",
};

/** These say what happened, and not how the template is now. */
const TEMPLATE_EVENTS: Record<string, string | undefined> = {
  REINSTATED: "APPROVED",
  UNARCHIVED: "APPROVED",
  UNPAUSED: "APPROVED",
};

type Contact = z.infer<typeof contactSchema>;
type Message = z.infer<typeof messageSchema>;

/** Null when it is not a webhook of ours at all. */
export function readWebhook(payload: unknown): WebhookItem[] | null {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) return null;
  return parsed.data.entry.flatMap((entry) =>
    entry.changes.flatMap(({ field, value }) =>
      readChange(entry.id, field, value),
    ),
  );
}

function readChange(
  wabaId: string,
  field: string,
  value: unknown,
): WebhookItem[] {
  const invalid: WebhookItem[] = [{ kind: "invalid", field }];
  if (field === "messages") {
    const parsed = messagesSchema.safeParse(value);
    if (!parsed.success) return invalid;
    const { metadata, contacts, messages, statuses } = parsed.data;
    const phoneNumberId = metadata.phone_number_id;
    return [
      ...(messages ?? []).flatMap((message) =>
        readMessage(phoneNumberId, contacts ?? [], message),
      ),
      ...(statuses ?? []).flatMap((status) =>
        readStatus(phoneNumberId, contacts ?? [], status),
      ),
    ];
  }
  if (ACCOUNT_FIELDS.has(field)) return [{ kind: "account", wabaId }];
  if (field === "message_template_components_update") {
    return [{ kind: "template-content", wabaId }];
  }
  if (
    field === "message_template_status_update" ||
    field === "message_template_quality_update" ||
    field === "template_category_update"
  ) {
    const parsed = templateSchema.safeParse(value);
    if (!parsed.success) return invalid;
    const change = readTemplateChange(parsed.data);
    return Object.keys(change).length === 0
      ? []
      : [
          {
            kind: "template",
            wabaId,
            metaTemplateId: parsed.data.message_template_id,
            change,
          },
        ];
  }
  return []; // a field that Pingo has no use for
}

function readTemplateChange(
  data: z.infer<typeof templateSchema>,
): TemplateChange {
  // FLAGGED is only a warning: it can still be sent.
  const event = data.event === "FLAGGED" ? null : data.event;
  return {
    ...(event && {
      status: TEMPLATE_EVENTS[event] ?? event,
      rejectedReason:
        data.reason && data.reason !== "NONE" ? data.reason : null,
    }),
    ...(data.new_quality_score && { quality: data.new_quality_score }),
    // Without a previous one, it is only what will happen.
    ...(data.previous_category &&
      data.new_category && { category: data.new_category }),
  };
}

const isPhone = (value: string | null | undefined): value is string =>
  /^\d{5,20}$/.test(value ?? "");

/** Any of the two ids may be missing, in the item or in its contact. So the only
 *  contact is used too, but never with another id: that is somebody else. */
function readIdentity(
  contacts: Contact[],
  bsuid: string | null | undefined,
  phone: string | null | undefined,
): OfficialIdentity | null {
  const contact =
    contacts.find(
      (candidate) =>
        (bsuid && candidate.user_id === bsuid) ||
        (phone && candidate.wa_id === phone),
    ) ??
    contacts.find(
      (only) =>
        contacts.length === 1 &&
        !(bsuid && only.user_id) &&
        !(phone && only.wa_id),
    );
  const identity: OfficialIdentity = {
    bsuid: bsuid || contact?.user_id || null,
    phone: [phone, contact?.wa_id].find(isPhone) ?? null,
    username: contact?.profile?.username || null,
    name: contact?.profile?.name || null,
  };
  return identity.bsuid === null && identity.phone === null ? null : identity;
}

function readError(
  errors: z.infer<typeof errorsSchema>,
): StoredMetaError | null {
  const error = errors?.[0];
  if (!error) return null;
  const code = error.code ?? null;
  const details = error.error_data?.details ?? error.message ?? error.title;
  return {
    code,
    reason: metaErrorReason(code),
    details: details?.slice(0, MAX_DETAILS) ?? null,
  };
}

function readMessage(
  phoneNumberId: string,
  contacts: Contact[],
  value: unknown,
): WebhookItem[] {
  const parsed = messageSchema.safeParse(value);
  if (!parsed.success) return [{ kind: "invalid", field: "messages" }];
  const message = parsed.data;
  // Groups are not supported. As a chat with its author, it would be wrong.
  if (message.group_id) return [];

  const { system } = message;
  if (message.type === "system" && system?.previous_user_id) {
    const current: OfficialIdentity = {
      bsuid: system.user_id || null,
      phone: isPhone(system.wa_id) ? system.wa_id : null,
    };
    return current.bsuid === null
      ? [{ kind: "invalid", field: "messages" }]
      : [
          {
            kind: "identity",
            phoneNumberId,
            change: { previousBsuid: system.previous_user_id, current },
          },
        ];
  }

  const from = readIdentity(contacts, message.from_user_id, message.from);
  if (!from) return [{ kind: "invalid", field: "messages" }];
  if (message.type === "reaction" && message.reaction) {
    return [
      {
        kind: "reaction",
        phoneNumberId,
        reaction: {
          from,
          waMessageId: message.id,
          targetWaMessageId: message.reaction.message_id,
          emoji: message.reaction.emoji ?? "",
          occurredAt: message.timestamp,
        },
      },
    ];
  }
  const { type, content, mimeType } = readContent(message);
  const referral = readReferral(message.referral);
  return [
    {
      kind: "message",
      phoneNumberId,
      message: {
        from,
        waMessageId: message.id,
        type,
        content: referral ? { ...content, referral } : content,
        raw: value,
        media: mimeType === undefined ? null : { mimeType },
        replyToWaMessageId: message.context?.id ?? null,
        isForwarded:
          message.context?.forwarded === true ||
          message.context?.frequently_forwarded === true,
        occurredAt: message.timestamp,
        error: readError(message.errors),
        opensWindow: type !== "system",
      },
    },
  ];
}

/** Only what Meta said; its links to the ad's picture expire, so they are
 *  left in the raw item. */
function readReferral(referral: Message["referral"]): StoredReferral | null {
  if (!referral) return null;
  const read: StoredReferral = {
    ...(referral.source_type && { sourceType: referral.source_type }),
    ...(referral.source_id && { sourceId: referral.source_id }),
    ...(referral.source_url && { sourceUrl: referral.source_url }),
    ...(referral.headline && { headline: referral.headline }),
    ...(referral.body && { body: referral.body }),
    ...(referral.media_type && { mediaType: referral.media_type }),
    ...(referral.ctwa_clid && { ctwaClid: referral.ctwa_clid }),
  };
  return Object.keys(read).length === 0 ? null : read;
}

function readContent(message: Message): {
  type: StoredMessageType;
  content: StoredContent;
  /** Undefined when there is no file. */
  mimeType?: string | null;
} {
  const quoted: StoredContent = message.context?.id
    ? { quotedWaMessageId: message.context.id }
    : {};
  const withText = (value: string | null | undefined): StoredContent =>
    value ? { text: value } : {};

  switch (message.type) {
    case "text":
      if (!message.text) break;
      return {
        type: "text",
        content: { text: message.text.body, ...quoted },
      };
    case "image":
    case "audio":
    case "video":
    case "document":
    case "sticker": {
      const media = message[message.type];
      if (!media) break;
      return {
        type: message.type,
        content: {
          ...withText(media.caption),
          media: {
            ...(media.mime_type && { mimeType: media.mime_type }),
            ...(media.filename && { fileName: media.filename }),
            ...(message.type === "audio" && media.voice && { voice: true }),
            ...(message.type === "sticker" &&
              media.animated && { animated: true }),
          },
          ...quoted,
        },
        mimeType: media.mime_type ?? null,
      };
    }
    case "location": {
      const { location } = message;
      if (!location) break;
      return {
        type: "location",
        content: {
          location: {
            latitude: location.latitude,
            longitude: location.longitude,
            ...(location.name && { name: location.name }),
            ...(location.address && { address: location.address }),
          },
          ...quoted,
        },
      };
    }
    case "contacts":
      return {
        type: "contact",
        content: {
          contacts: (message.contacts ?? []).map((card) => {
            const phones = (card.phones ?? []).flatMap(({ wa_id, phone }) =>
              wa_id || phone ? [(wa_id || phone)!] : [],
            );
            return {
              ...(card.name?.formatted_name && {
                name: card.name.formatted_name,
              }),
              ...(phones.length > 0 && { phones }),
            };
          }),
          ...quoted,
        },
      };
    case "button": {
      const { button } = message;
      return {
        type: "interactive",
        content: {
          ...withText(button?.text),
          reply: {
            kind: "button",
            ...(button?.payload && { id: button.payload }),
            ...(button?.text && { title: button.text }),
          },
          ...quoted,
        },
      };
    }
    case "interactive": {
      const { button_reply, list_reply, nfm_reply } = message.interactive ?? {};
      const choice = button_reply ?? list_reply;
      // An answer of a kind that Meta made after this was written.
      if (!choice && !nfm_reply)
        return { type: "interactive", content: quoted };
      const kind = button_reply ? "button" : list_reply ? "list" : "flow";
      const title = choice?.title ?? nfm_reply?.body ?? nfm_reply?.name;
      return {
        type: "interactive",
        content: {
          ...withText(title),
          reply: {
            kind,
            ...(choice?.id && { id: choice.id }),
            ...(title && { title }),
          },
          ...quoted,
        },
      };
    }
    case "system":
      return { type: "system", content: withText(message.system?.body) };
  }
  // Somebody did send something: say so, instead of hiding it.
  return {
    type: "unsupported",
    content: { unsupported: { kind: message.type }, ...quoted },
  };
}

function readStatus(
  phoneNumberId: string,
  contacts: Contact[],
  value: unknown,
): WebhookItem[] {
  const parsed = statusSchema.safeParse(value);
  if (!parsed.success) return [{ kind: "invalid", field: "messages" }];
  const data = parsed.data;
  const status = STATUSES[data.status];
  if (!status) return []; // a new one, which says nothing that we show
  return [
    {
      kind: "status",
      phoneNumberId,
      update: {
        waMessageId: data.id,
        reference: data.biz_opaque_callback_data || null,
        status,
        occurredAt: data.timestamp,
        to: readIdentity(contacts, data.recipient_user_id, data.recipient_id),
        error:
          status === "FAILED"
            ? (readError(data.errors) ?? {
                code: null,
                reason: "unknown_error",
                details: null,
              })
            : null,
        pricing: data.pricing
          ? {
              category: data.pricing.category ?? null,
              type: data.pricing.type ?? null,
            }
          : null,
      },
    },
  ];
}
