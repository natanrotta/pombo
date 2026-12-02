import { z } from "zod";
import type {
  InstagramContext,
  InstagramPostRef,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";

/** The webhook fields that Pingo reads, for who sets them up. */
export const INSTAGRAM_WEBHOOK_FIELDS = [
  "messages",
  "message_edit",
  "message_reactions",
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
    .object({ url: z.string().nullish(), ig_post_media_id: id.nullish() })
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
      attachments: z.array(attachmentSchema).nullish(),
      is_echo: z.boolean().nullish(),
      is_deleted: z.boolean().nullish(),
      is_unsupported: z.boolean().nullish(),
      reply_to: z
        .object({
          mid: z.string().nullish(),
          story: z.object({ id: id.nullish() }).passthrough().nullish(),
        })
        .nullish(),
      referral: z.unknown().nullish(),
    })
    .nullish(),
  message_edit: z.object({ mid: z.string(), text }).nullish(),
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

/** What each kind of file is in the chat. */
const MEDIA: Record<string, StoredMessageType> = {
  image: "image",
  video: "video",
  audio: "audio",
  file: "document",
};

/** What is shared: a post, a reel or a story, whose picture Meta sends. */
const SHARES = new Set(["share", "ig_post", "ig_reel", "reel", "story"]);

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
    case "message_edit":
    case "message_reactions":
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
  if (!event.message) return []; // read receipts, postbacks: not read here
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
        parts: message.is_deleted ? [] : readParts(message, occurredAt),
        occurredAt,
        raw: value,
      },
    },
  ];
}

type EventMessage = NonNullable<z.infer<typeof eventSchema>["message"]>;

function readParts(
  message: EventMessage,
  occurredAt: Date,
): InstagramMessagePart[] {
  const context: InstagramContext | null = message.reply_to?.story
    ? "story_reply"
    : message.referral
      ? "ad"
      : null;
  const caption = message.text ?? undefined;
  const at = (index: number): Date => new Date(occurredAt.getTime() + index);
  const midOf = (index: number): string =>
    index === 0 ? message.mid : `${message.mid}#${index}`;

  if (message.is_unsupported) {
    return [
      {
        mid: message.mid,
        type: "unsupported",
        content: {
          unsupported: { kind: "unsupported" },
          ...(caption === undefined ? {} : { text: caption }),
        },
        mediaUrl: null,
        occurredAt,
      },
    ];
  }
  const attachments = message.attachments ?? [];
  if (attachments.length === 0) {
    return [
      {
        mid: message.mid,
        type: "text",
        content: {
          text: caption ?? "",
          ...(context && { instagram: { context } }),
        },
        mediaUrl: null,
        occurredAt,
      },
    ];
  }
  return attachments.map((attachment, index): InstagramMessagePart => {
    const url = attachment.payload?.url ?? null;
    const text = index === 0 ? caption : undefined;
    const media = MEDIA[attachment.type];
    const base = {
      mid: midOf(index),
      occurredAt: at(index),
      mediaUrl: url,
    };
    if (media) {
      return {
        ...base,
        type: media,
        content: {
          media: {},
          ...(text === undefined ? {} : { text }),
          ...(context && { instagram: { context } }),
        },
      };
    }
    if (SHARES.has(attachment.type)) {
      const mediaId = attachment.payload?.ig_post_media_id ?? null;
      const post: InstagramPostRef = mediaId === null ? {} : { mediaId };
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
    // A sticker, an ephemeral file or something new: nothing to show of it.
    return {
      ...base,
      mediaUrl: null,
      type: "unsupported",
      content: {
        unsupported: { kind: attachment.type },
        ...(text === undefined ? {} : { text }),
      },
    };
  });
}
