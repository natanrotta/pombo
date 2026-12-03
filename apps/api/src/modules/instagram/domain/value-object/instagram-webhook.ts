import { z } from "zod";
import type {
  InstagramContext,
  InstagramPostRef,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";

/** The webhook fields that Pingo reads, for who sets them up. */
/** What Instagram's own login asks for: the account, its Direct and its
 *  comments (which carry the mentions too). */
export const INSTAGRAM_LOGIN_SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
  "instagram_business_manage_comments",
];

export const INSTAGRAM_WEBHOOK_FIELDS = [
  "messages",
  // A button of a button template was tapped.
  "messaging_postbacks",
  "message_edit",
  "message_reactions",
  // The person saw our messages: they become READ.
  "messaging_seen",
  "comments",
  "live_comments",
  "mentions",
];

/** One row of the chat. A message with several files becomes one row per file,
 *  and only the first one has Meta's id as it is. */
export interface InstagramMessagePart {
  mid: string;
  type: StoredMessageType;
  content: StoredContent;
  /** Where the file is: Meta's CDN, for a while. Null without a file. */
  mediaUrl: string | null;
  /** By Meta's clock; each part one millisecond after the other. */
  occurredAt: Date;
}

export interface InstagramMessage {
  /** Meta's id of the message. */
  mid: string;
  /** The person on the other side, whoever wrote. */
  peer: string;
  /** The account wrote it: on the Instagram app, through Pingo, or through
   *  another tool. */
  isEcho: boolean;
  isDeleted: boolean;
  /** The message it answers, when it answers one. */
  replyToMid: string | null;
  parts: InstagramMessagePart[];
  occurredAt: Date;
  /** The webhook item, for who investigates. */
  raw: unknown;
}

/** One thing that happened. Each one can be processed, and repeated, alone. */
export type InstagramWebhookItem =
  | { kind: "message"; accountId: string; message: InstagramMessage }
  | {
      kind: "edit";
      accountId: string;
      peer: string;
      mid: string;
      /** Null when Meta did not send the new text: the old one stays. */
      text: string | null;
      occurredAt: Date;
    }
  | {
      kind: "reaction";
      accountId: string;
      peer: string;
      /** The message reacted to. */
      mid: string;
      /** Empty when the reaction was removed. */
      emoji: string;
      occurredAt: Date;
    }
  | {
      kind: "comment";
      accountId: string;
      isLive: boolean;
      commentId: string;
      mediaId: string | null;
      parentId: string | null;
      /** Meta's `media_product_type` of the post: `FEED`, `REELS`… */
      productType: string | null;
      author: { id: string | null; username: string | null };
      text: string | null;
      /** Its author or its post is missing, as in the older shape (only the
       *  comment's id and text): the rest has to be asked of Meta. */
      isPartial: boolean;
      occurredAt: Date;
    }
  | {
      kind: "mention";
      accountId: string;
      mediaId: string;
      /** Null when it is in the caption of the post. */
      commentId: string | null;
      occurredAt: Date;
    }
  | {
      /** The person saw our messages (`messaging_seen`) or got them
       *  (`delivery`): the ones we sent up to `watermark`, and `mids`. */
      kind: "read" | "delivery";
      accountId: string;
      peer: string;
      mids: string[];
      /** Meta's `watermark` when it says one, else when it happened. */
      watermark: Date;
    }
  /** It should be understood, and it is not. */
  | { kind: "invalid"; field: string };

const id = z.union([z.string(), z.number()]).transform(String);
/** Ids that become paths of Meta's API (a person, a post, a comment). Meta's are
 *  numbers, so nothing else is accepted. */
const pathId = id.pipe(z.string().regex(/^\d{1,30}$/));
const text = z.string().nullish();
/** Meta's examples are in milliseconds, its text says nothing, and other
 *  products of theirs use seconds. */
const time = z.coerce
  .number()
  .positive()
  .transform((value) => new Date(value < 1e12 ? value * 1000 : value));

const payloadSchema = z.object({
  object: z.literal("instagram"),
  entry: z.array(
    z.object({
      id,
      time: time.nullish(),
      messaging: z.array(z.unknown()).nullish(),
      changes: z
        .array(z.object({ field: z.string(), value: z.unknown() }))
        .nullish(),
    }),
  ),
});

const attachmentSchema = z.object({
  type: z.string(),
  payload: z
    .object({
      url: z.string().nullish(),
      /** A sticker of Instagram's own. */
      sticker_id: id.nullish(),
      ig_post_media_id: id.nullish(),
      reel_video_id: id.nullish(),
      /** The caption of a shared post or reel. */
      title: z.string().nullish(),
      /** A template (an echo of one sent by another tool). */
      template_type: z.string().nullish(),
      text: z.string().nullish(),
      buttons: z
        .array(
          z
            .object({
              type: z.string().nullish(),
              title: z.string().nullish(),
              url: z.string().nullish(),
              payload: z.string().nullish(),
            })
            .passthrough(),
        )
        .nullish(),
    })
    .passthrough()
    .nullish(),
});

const eventSchema = z.object({
  sender: z.object({ id: pathId }),
  recipient: z.object({ id: pathId }),
  timestamp: time,
  message: z
    .object({
      mid: z.string(),
      text,
      /** Each one is read alone: one of a shape never seen is unsupported,
       *  and the message is still kept. */
      attachments: z.array(z.unknown()).nullish(),
      is_echo: z.boolean().nullish(),
      is_deleted: z.boolean().nullish(),
      is_unsupported: z.boolean().nullish(),
      /** The person tapped a quick reply: `text` is its title. */
      quick_reply: z.object({ payload: z.string().nullish() }).nullish(),
      reply_to: z
        .object({
          mid: z.string().nullish(),
          story: z.object({ id: id.nullish() }).passthrough().nullish(),
        })
        .nullish(),
      referral: z.unknown().nullish(),
    })
    .nullish(),
  /** The person tapped a button of a button template. */
  postback: z
    .object({
      mid: z.string().nullish(),
      title: z.string().nullish(),
      payload: z.string().nullish(),
    })
    .nullish(),
  message_edit: z.object({ mid: z.string(), text }).nullish(),
  /** `messaging_seen`: Instagram names the newest message seen; Messenger's
   *  shape has a watermark instead. */
  read: z
    .object({ mid: z.string().nullish(), watermark: time.nullish() })
    .nullish(),
  /** Messenger's `message_deliveries`, should Instagram send it. */
  delivery: z
    .object({
      mids: z.array(z.string()).nullish(),
      watermark: time.nullish(),
    })
    .nullish(),
  reaction: z
    .object({
      mid: z.string(),
      action: z.enum(["react", "unreact"]),
      emoji: text,
    })
    .nullish(),
});

const commentSchema = z.object({
  id: pathId,
  text,
  parent_id: pathId.nullish(),
  from: z.object({ id: id.nullish(), username: text }).nullish(),
  media: z
    .object({ id: pathId, media_product_type: z.string().max(40).nullish() })
    .nullish(),
});

const mentionSchema = z.object({
  media_id: pathId,
  comment_id: pathId.nullish(),
});

/** What each kind of file is in the chat. A GIF the person sends is not one
 *  of them: see `unshownFile`. */
const MEDIA: Record<string, StoredMessageType> = {
  image: "image",
  animated_image: "image",
  video: "video",
  audio: "audio",
  file: "document",
};

/** What is shared: a post, a reel or a story, whose picture Meta sends; with
 *  what Meta calls the product (`media_product_type`), when it says. */
const SHARES: Record<string, string | null> = {
  share: null,
  ig_post: "FEED",
  ig_reel: "REELS",
  reel: "REELS",
  story: "STORY",
};

/** How Instagram's heart is kept: as its emoji, as a text. */
export const INSTAGRAM_HEART_TEXT = "❤️";

/** Whatever a person writes is kept; a caption is cut where Instagram cuts
 *  its own. */
const CAPTION_MAX = 2200;

/** A GIF of Giphy comes as an image whose file is a `.gif`. */
const isGif = (type: string, url: string | null): boolean => {
  if (type === "animated_image") return true;
  if (type !== "image" || url === null) return false;
  try {
    const { hostname, pathname } = new URL(url);
    return (
      pathname.toLowerCase().endsWith(".gif") || hostname.endsWith("giphy.com")
    );
  } catch {
    return false;
  }
};

/** Giphy names a sticker in the id of its file: base64 of `…&ct=s`. */
const isGiphySticker = (url: string | null): boolean => {
  if (url === null) return false;
  try {
    const { hostname, pathname } = new URL(url);
    if (!hostname.endsWith("giphy.com")) return false;
    const giphyId = pathname.split("/").find((step) => step.startsWith("v1."));
    if (!giphyId) return false;
    const decoded = Buffer.from(giphyId.slice(3), "base64").toString("utf8");
    return new URLSearchParams(decoded).get("ct") === "s";
  } catch {
    return false;
  }
};

/**
 * Why a file the person sent cannot be shown, or null when it can. A GIF or a
 * sticker comes from Giphy (or as Instagram's own `sticker_id`), whose files
 * Pingo does not fetch; a file without its URL (a photo seen once) has nothing
 * to show. Each is kept as unsupported, so the person's message is never lost.
 */
function unshownFile(
  type: string,
  payload: { url?: string | null; sticker_id?: string | null } | null,
): string | null {
  const url = payload?.url ?? null;
  if (type === "sticker" || payload?.sticker_id || isGiphySticker(url)) {
    return "sticker";
  }
  if (isGif(type, url)) return "gif";
  if (url === null) return type;
  return null;
}

/** Meta's ids of posts are numbers: anything else is no post. */
const postIdOf = (value: string | null | undefined): string | undefined =>
  value && /^\d{1,30}$/.test(value) ? value : undefined;

export function readInstagramWebhook(
  payload: unknown,
): InstagramWebhookItem[] | null {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) return null;
  return parsed.data.entry.flatMap((entry) => {
    const accountId = entry.id;
    const at = entry.time ?? new Date();
    return [
      ...(entry.messaging ?? []).flatMap((item) =>
        readEvent(accountId, "messaging", item),
      ),
      ...(entry.changes ?? []).flatMap(({ field, value }) =>
        readChange(accountId, field, value, at),
      ),
    ];
  });
}

function readChange(
  accountId: string,
  field: string,
  value: unknown,
  at: Date,
): InstagramWebhookItem[] {
  switch (field) {
    case "messages":
    case "messaging_postbacks":
    case "message_edit":
    case "message_reactions":
    case "messaging_seen":
      return readEvent(accountId, field, value);
    case "comments":
    case "live_comments": {
      const parsed = commentSchema.safeParse(value);
      if (!parsed.success) return [{ kind: "invalid", field }];
      const comment = parsed.data;
      return [
        {
          kind: "comment",
          accountId,
          isLive: field === "live_comments",
          commentId: comment.id,
          mediaId: comment.media?.id ?? null,
          parentId: comment.parent_id ?? null,
          productType: comment.media?.media_product_type ?? null,
          author: {
            id: comment.from?.id ?? null,
            username: comment.from?.username ?? null,
          },
          text: comment.text ?? null,
          isPartial: !comment.from || !comment.media,
          occurredAt: at,
        },
      ];
    }
    case "mentions": {
      const parsed = mentionSchema.safeParse(value);
      if (!parsed.success) return [{ kind: "invalid", field }];
      return [
        {
          kind: "mention",
          accountId,
          mediaId: parsed.data.media_id,
          commentId: parsed.data.comment_id ?? null,
          occurredAt: at,
        },
      ];
    }
    default:
      return []; // a field that Pingo has no use for
  }
}

function readEvent(
  accountId: string,
  field: string,
  value: unknown,
): InstagramWebhookItem[] {
  const parsed = eventSchema.safeParse(value);
  if (!parsed.success) return [{ kind: "invalid", field }];
  const event = parsed.data;
  const fromAccount = event.sender.id === accountId;
  const peer = fromAccount ? event.recipient.id : event.sender.id;
  const occurredAt = event.timestamp;

  if (event.reaction) {
    // Meta never tells about the reactions of the account itself.
    if (fromAccount) return [];
    return [
      {
        kind: "reaction",
        accountId,
        peer,
        mid: event.reaction.mid,
        emoji:
          event.reaction.action === "react" ? (event.reaction.emoji ?? "") : "",
        occurredAt,
      },
    ];
  }
  if (event.message_edit) {
    return [
      {
        kind: "edit",
        accountId,
        peer,
        mid: event.message_edit.mid,
        text: event.message_edit.text ?? null,
        occurredAt,
      },
    ];
  }
  if (event.postback) {
    // Only the person taps; Meta tells nothing else of the account's.
    if (fromAccount) return [];
    return [
      {
        kind: "message",
        accountId,
        message: readPostback(event.postback, peer, occurredAt, value),
      },
    ];
  }
  const receipt = event.read ?? event.delivery;
  if (receipt) {
    // Only the person's receipts are about our messages.
    if (fromAccount) return [];
    const mids = event.read
      ? event.read.mid
        ? [event.read.mid]
        : []
      : (event.delivery?.mids ?? []);
    return [
      {
        kind: event.read ? "read" : "delivery",
        accountId,
        peer,
        mids,
        watermark: receipt.watermark ?? occurredAt,
      },
    ];
  }
  if (!event.message) return [];
  const { message } = event;
  return [
    {
      kind: "message",
      accountId,
      message: {
        mid: message.mid,
        peer,
        isEcho: fromAccount || message.is_echo === true,
        isDeleted: message.is_deleted === true,
        replyToMid: message.reply_to?.mid ?? null,
        parts: message.is_deleted
          ? []
          : quoting(
              readParts(
                message,
                occurredAt,
                fromAccount || message.is_echo === true,
              ),
              message.reply_to?.mid,
            ),
        occurredAt,
        raw: value,
      },
    },
  ];
}

/** A message that answers another one says which, as the other channels do
 *  (`quotedWaMessageId`): the first of its rows, which the others follow. */
function quoting(
  parts: InstagramMessagePart[],
  quotedMid: string | null | undefined,
): InstagramMessagePart[] {
  if (!quotedMid) return parts;
  return parts.map((part, index) =>
    index === 0
      ? { ...part, content: { ...part.content, quotedWaMessageId: quotedMid } }
      : part,
  );
}

type EventMessage = NonNullable<z.infer<typeof eventSchema>["message"]>;
type EventPostback = NonNullable<z.infer<typeof eventSchema>["postback"]>;

/** A tap on a button of a button template: a message of the person, whose
 *  reply has the button's payload. Meta's `mid` may be the one of the message
 *  with the buttons, so the tap's own id is made of it and of when: a repeated
 *  webhook is the same message, and two taps are two. The colon keeps it from
 *  being taken for a message of Meta's (it cannot be quoted or reacted to). */
function readPostback(
  postback: EventPostback,
  peer: string,
  occurredAt: Date,
  raw: unknown,
): InstagramMessage {
  const mid = `postback:${postback.mid ?? peer}:${occurredAt.getTime()}`;
  const title = postback.title ?? undefined;
  return {
    mid,
    peer,
    isEcho: false,
    isDeleted: false,
    replyToMid: null,
    parts: [
      {
        mid,
        type: "interactive",
        content: {
          ...(title !== undefined && { text: title }),
          reply: {
            kind: "postback",
            ...(postback.payload && { id: postback.payload }),
            ...(title !== undefined && { title }),
          },
        },
        mediaUrl: null,
        occurredAt,
      },
    ],
    occurredAt,
    raw,
  };
}

/** A template that the account sent through another tool, as its echo has
 *  it. Only the button template is understood. */
function readTemplate(
  payload: NonNullable<Attachment["payload"]>,
): StoredContent | null {
  if (payload.template_type !== "button") return null;
  return {
    ...(payload.text && { text: payload.text }),
    interactive: {
      kind: "button_template",
      buttons: (payload.buttons ?? []).map((button) => ({
        title: button.title ?? "",
        ...(button.url && { url: button.url }),
        ...(button.payload && { id: button.payload }),
      })),
    },
  };
}

/** Something the person sent that Pingo does not show: it keeps its place,
 *  with what Meta said it is. */
const unsupportedPart = (
  base: Pick<InstagramMessagePart, "mid" | "occurredAt">,
  kind: string,
  text: string | undefined,
): InstagramMessagePart => ({
  ...base,
  mediaUrl: null,
  type: "unsupported",
  content: {
    unsupported: { kind },
    ...(text === undefined ? {} : { text }),
  },
});

type Attachment = z.infer<typeof attachmentSchema>;

/** `isEcho`: the account sent it, maybe through Pingo, whose row of a GIF is
 *  a file that its echo must match. */
function readParts(
  message: EventMessage,
  occurredAt: Date,
  isEcho: boolean,
): InstagramMessagePart[] {
  const story = message.reply_to?.story;
  const context: InstagramContext | null = story
    ? "story_reply"
    : message.referral
      ? "ad"
      : null;
  // The story it answers is a post of the account: its picture can be read
  // while it lasts.
  const storyId = postIdOf(story?.id);
  const about = context && {
    instagram: {
      context,
      ...(storyId && { post: { mediaId: storyId, productType: "STORY" } }),
    },
  };
  const caption = message.text ?? undefined;
  const at = (index: number): Date => new Date(occurredAt.getTime() + index);
  const midOf = (index: number): string =>
    index === 0 ? message.mid : `${message.mid}#${index}`;

  const attachments = (message.attachments ?? []).map(
    (raw): Attachment | null => attachmentSchema.safeParse(raw).data ?? null,
  );
  if (message.is_unsupported) {
    // Meta names no more of it than the type of its first file, at best.
    const kind = attachments[0]?.type ?? "unsupported";
    return [unsupportedPart({ mid: message.mid, occurredAt }, kind, caption)];
  }
  if (message.quick_reply) {
    // Its title is the text, and its payload names it.
    const { payload } = message.quick_reply;
    return [
      {
        mid: message.mid,
        type: "interactive",
        content: {
          ...(caption !== undefined && { text: caption }),
          reply: {
            kind: "quick_reply",
            ...(payload && { id: payload }),
            ...(caption !== undefined && { title: caption }),
          },
          ...about,
        },
        mediaUrl: null,
        occurredAt,
      },
    ];
  }
  if (attachments.length === 0) {
    // Neither a text nor a file: a shape that Meta has not told about.
    if (caption === undefined) {
      return [
        unsupportedPart({ mid: message.mid, occurredAt }, "unknown", undefined),
      ];
    }
    return [
      {
        mid: message.mid,
        type: "text",
        content: { text: caption, ...about },
        mediaUrl: null,
        occurredAt,
      },
    ];
  }
  return attachments.map((attachment, index): InstagramMessagePart => {
    const text = index === 0 ? caption : undefined;
    if (attachment === null) {
      return unsupportedPart(
        { mid: midOf(index), occurredAt: at(index) },
        "unknown",
        text,
      );
    }
    const url = attachment.payload?.url ?? null;
    const media = MEDIA[attachment.type];
    const base = {
      mid: midOf(index),
      occurredAt: at(index),
      mediaUrl: url,
    };
    const unshown =
      isEcho || !(media || attachment.type === "sticker")
        ? null
        : unshownFile(attachment.type, attachment.payload ?? null);
    if (unshown !== null) return unsupportedPart(base, unshown, text);
    if (media) {
      return {
        ...base,
        type: media,
        content: {
          media: isGif(attachment.type, url) ? { gif: true } : {},
          ...(text === undefined ? {} : { text }),
          ...about,
        },
      };
    }
    // The big heart: no file, and it reads as its emoji.
    if (attachment.type === "like_heart") {
      return {
        ...base,
        mediaUrl: null,
        type: "text",
        content: { text: text ?? INSTAGRAM_HEART_TEXT, ...about },
      };
    }
    if (attachment.type in SHARES) {
      const payload = attachment.payload;
      const mediaId = postIdOf(
        payload?.ig_post_media_id ?? payload?.reel_video_id,
      );
      const productType = SHARES[attachment.type];
      const title = payload?.title?.slice(0, CAPTION_MAX);
      const post: InstagramPostRef = {
        ...(mediaId && { mediaId }),
        ...(productType && { productType }),
        ...(title && { title }),
      };
      return {
        ...base,
        type: "share",
        content: {
          media: {},
          ...(text === undefined ? {} : { text }),
          instagram: { post },
        },
      };
    }
    const template =
      attachment.type === "template" && attachment.payload
        ? readTemplate(attachment.payload)
        : null;
    if (template) {
      return {
        ...base,
        mediaUrl: null,
        type: "interactive",
        content: { ...template, ...(text === undefined ? {} : { text }) },
      };
    }
    // The person mentioned the account in a story: the story is the file.
    if (attachment.type === "story_mention") {
      return {
        ...base,
        type: "mention",
        content: {
          media: {},
          ...(text === undefined ? {} : { text }),
          instagram: { context: "story_mention" },
        },
      };
    }
    // A photo seen once (`ephemeral`) or something new: nothing to show of it.
    return unsupportedPart(base, attachment.type, text);
  });
}
