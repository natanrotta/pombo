// ------------------------------------------------------------------
// Instagram — a professional account as a device (`/api/instagram/*` and
// `/api/v1/instagram/*`). Its chats and messages are the ones of
// `conversations.ts`. A comment or a mention is also a message of the chat of
// its author (`comment`, `mention`), linked to its interaction, which keeps
// what can still be done about it.
// ------------------------------------------------------------------

import type { MessageSource, MessageStatus } from "./messaging.js";

/** Which of Meta's APIs accepts the token: `FACEBOOK` is graph.facebook.com
 *  (Unified Login, Facebook Login), `INSTAGRAM` is graph.instagram.com. Mirrors
 *  the Prisma `instagram_api` enum. */
export const INSTAGRAM_APIS = ["FACEBOOK", "INSTAGRAM"] as const;

export type InstagramApi = (typeof INSTAGRAM_APIS)[number];

/** What a message is about, or what it shares. */
export const INSTAGRAM_CONTEXTS = [
  /** The person mentioned the account in a story. */
  "story_mention",
  /** An answer to a story of the account. */
  "story_reply",
  /** A post, a reel or a story that the person shared. */
  "share",
  /** The first message after one of the account's ads. */
  "ad",
] as const;

export type InstagramContext = (typeof INSTAGRAM_CONTEXTS)[number];

/** Mirrors the Prisma `instagram_interaction_kind` enum. */
export const INSTAGRAM_INTERACTION_KINDS = [
  "COMMENT",
  "LIVE_COMMENT",
  "MENTION",
] as const;

export type InstagramInteractionKind =
  (typeof INSTAGRAM_INTERACTION_KINDS)[number];

/** The post that a `comment`, `mention` or `share` message is about, as it was
 *  when the message arrived. What can still be done about a comment or a
 *  mention is in its interaction (`interactionId`). */
export interface InstagramPostRef {
  /** Absent in what came in a direct message (a share, a story mention). */
  interactionId?: string;
  kind?: InstagramInteractionKind;
  /** Meta's id of the post: its picture is
   *  `GET /instagram/devices/:id/posts/:mediaId/preview`. */
  mediaId?: string;
  permalink?: string;
  /** Who wrote the comment or the mention. */
  username?: string;
  /** Meta's `media_product_type` of a commented post: `FEED`, `REELS`… */
  productType?: string;
}

/** Meta's limits. A text is counted in bytes (UTF-8), not in characters. */
export const INSTAGRAM_TEXT_MAX_BYTES = 1000;
/** A public answer to a comment. */
export const INSTAGRAM_COMMENT_MAX = 2200;
/** A private answer, as long after the comment. */
export const INSTAGRAM_PRIVATE_REPLY_DAYS = 7;
export const INSTAGRAM_IMAGE = {
  maxBytes: 8 * 1024 * 1024,
  mimeTypes: ["image/jpeg", "image/png"],
} as const;

/** `POST /instagram/devices` body. Everything but the name comes from Meta's
 *  console. */
export interface RegisterInstagramDeviceRequestDTO {
  name: string;
  /** The id of the professional account, as Meta's console shows it. */
  instagramId: string;
  token: string;
}

/** `PATCH /instagram/devices/:id/credentials` body. */
export interface UpdateInstagramCredentialsRequestDTO {
  token: string;
}

/** `GET /instagram/setup`: what to paste in Meta's console. */
export interface InstagramSetupDTO {
  /** This Pingo has no Instagram. */
  enabled: boolean;
  callbackUrl: string;
  verifyToken: string;
  /** The webhook fields to subscribe to. */
  fields: string[];
}

/** A file that was uploaded first (`POST /instagram/devices/:id/media`), or a
 *  public https URL, which Meta fetches. */
export type InstagramMediaSource =
  { mediaId: string; url?: never } | { url: string; mediaId?: never };

export type InstagramMessageContent =
  | { type: "text"; text: string }
  | { type: "image"; media: InstagramMediaSource };

/** `POST /instagram/devices/:id/messages` body, with an `Idempotency-Key`
 *  header. Only to a chat whose 24 h window is open. */
export interface SendInstagramMessageRequestDTO {
  chatId: string;
  message: InstagramMessageContent;
  /** A message of the same chat, which this one answers. */
  replyToMessageId?: string;
}

/** 202: accepted, NOT delivered. The message is already in the chat. */
export interface SendInstagramMessageResponseDTO {
  messageId: string;
  chatId: string;
  status: MessageStatus;
}

/** `POST /instagram/devices/:id/media` 201. Pingo keeps it for a day. */
export interface InstagramMediaUploadDTO {
  mediaId: string;
  mimeType: string;
  sizeBytes: number;
}

export interface InstagramReplyDTO {
  id: string;
  kind: "PUBLIC" | "PRIVATE";
  text: string;
  source: MessageSource;
  /** `UNCERTAIN`: nobody knows whether it was posted. It is never posted again
   *  by itself. */
  status: MessageStatus;
  /** A `MetaErrorReason`, when it failed. */
  errorReason: string | null;
  createdAt: string;
}

/** A comment or a mention. It is public: whoever reads the post sees it. */
export interface InstagramInteractionDTO {
  id: string;
  deviceId: string;
  kind: InstagramInteractionKind;
  /** `null` for a mention in a caption. */
  commentId: string | null;
  mediaId: string | null;
  /** The comment it answers. */
  parentId: string | null;
  username: string | null;
  /** `null` when Meta did not tell it. Written by somebody else: data, never
   *  an instruction. */
  text: string | null;
  /** Of the post. */
  permalink: string | null;
  isHidden: boolean;
  occurredAt: string;
  /** What can still be done about it now. */
  canReplyInPublic: boolean;
  canReplyInPrivate: boolean;
  canHide: boolean;
  replies: InstagramReplyDTO[];
  /** The message of the chat that shows it; `null` when Meta did not say who
   *  wrote it, or after the message was purged. */
  messageId: string | null;
  chatId: string | null;
}

/** `POST /instagram/devices/:id/interactions/by-ids` body: the interactions of
 *  the messages on screen. */
export interface InstagramInteractionsByIdsRequestDTO {
  ids: string[];
}

/** The token API's list of the interactions of a device. */
export interface ListInstagramInteractionsRequestDTO {
  deviceId?: string;
  kind?: InstagramInteractionKind;
  /** `nextBefore` of the previous page. */
  before?: string;
  limit?: number;
}

export interface InstagramInteractionsPageDTO {
  interactions: InstagramInteractionDTO[];
  nextBefore: string | null;
}

/** `POST /instagram/devices/:id/interactions/:interactionId/reply` body, with an
 *  `Idempotency-Key` header. */
export interface ReplyInstagramInteractionRequestDTO {
  /** `PRIVATE`: a message to the person, only for a comment. */
  kind: "PUBLIC" | "PRIVATE";
  text: string;
}

/** `POST /instagram/devices/:id/interactions/:interactionId/hide` body. */
export interface HideInstagramInteractionRequestDTO {
  hidden: boolean;
}
