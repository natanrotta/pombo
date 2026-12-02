import type { Readable } from "node:stream";
import type { InstagramApi } from "@pingo/shared-types";

/** What it takes to call Meta about one account. */
export interface InstagramAccess {
  instagramId: string;
  api: InstagramApi;
  token: string;
}

/** An account that a token reaches, and how. */
export interface InstagramAccount {
  api: InstagramApi;
  username: string;
  /** Null when it does not expire, or Meta does not say. */
  expiresAt: Date | null;
}

/** A message as Meta wants it, without who it goes to. It is also what is kept
 *  as the raw message. A file uploaded to Pingo is only a key until it leaves. */
export interface InstagramOutgoing {
  text?: string;
  image?: { url: string } | { storageKey: string };
  /** Meta's id of the message it answers. */
  replyToMid?: string;
}

export interface InstagramMentionDetails {
  text: string | null;
  username: string | null;
  permalink: string | null;
  occurredAt: Date | null;
}

/** Where the picture of a post is. Meta's URLs are signed and last a while. */
export interface InstagramPostMedia {
  /** `IMAGE`, `VIDEO`, `CAROUSEL_ALBUM`. */
  mediaType: string | null;
  mediaUrl: string | null;
  /** Of a video. */
  thumbnailUrl: string | null;
}

export interface InstagramDownload {
  body: Readable;
  mimeType: string;
}

/**
 * Meta's APIs for Instagram: graph.facebook.com or graph.instagram.com, as the
 * token decides. Every method raises `InstagramApiError` when Meta refuses, and
 * `InstagramUnreachableError` when nobody knows what happened.
 */
export interface IInstagramGraphApi {
  /** Which API accepts the token for this account. Refuses one that does not
   *  reach it. */
  inspect(token: string, instagramId: string): Promise<InstagramAccount>;
  /** From then on, Meta calls our webhook about this account. */
  subscribe(access: InstagramAccess, fields: string[]): Promise<void>;
  unsubscribe(access: InstagramAccess): Promise<void>;
  /** Only for graph.instagram.com, whose tokens last 60 days. */
  refreshToken(
    token: string,
  ): Promise<{ token: string; expiresAt: Date | null }>;

  /** `to` is the person's id. Returns Meta's id of the message. */
  send(
    access: InstagramAccess,
    to: string,
    message: { text: string } | { imageUrl: string },
    replyToMid: string | null,
  ): Promise<string>;
  markSeen(access: InstagramAccess, to: string): Promise<void>;
  profile(
    access: InstagramAccess,
    person: string,
  ): Promise<{ name: string | null; username: string | null }>;
  /** Meta keeps the received files on its CDN for a while. */
  download(url: string): Promise<InstagramDownload>;

  /** The single private answer to a comment. Returns the message's id, and the
   *  person it reached. */
  privateReply(
    access: InstagramAccess,
    commentId: string,
    text: string,
  ): Promise<{ mid: string; person: string | null }>;
  /** Returns the id of the new comment. */
  replyToComment(
    access: InstagramAccess,
    commentId: string,
    text: string,
  ): Promise<string>;
  /** On a post of somebody else's. */
  replyToMention(
    access: InstagramAccess,
    mediaId: string,
    commentId: string | null,
    text: string,
  ): Promise<string>;
  hideComment(
    access: InstagramAccess,
    commentId: string,
    hidden: boolean,
  ): Promise<void>;
  mention(
    access: InstagramAccess,
    mediaId: string,
    commentId: string | null,
  ): Promise<InstagramMentionDetails>;
  /** Of a post of the account. */
  permalink(access: InstagramAccess, mediaId: string): Promise<string | null>;
  /** A post of the account. */
  media(access: InstagramAccess, mediaId: string): Promise<InstagramPostMedia>;
  /** A post of somebody else's that mentions the account in its caption. */
  mentionedMedia(
    access: InstagramAccess,
    mediaId: string,
  ): Promise<InstagramPostMedia>;
}
