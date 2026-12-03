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

/** A professional account that a login with Facebook reaches: given itself
 *  (no `pageName`), or through the Page it is linked to. */
export interface InstagramLoginAccount {
  instagramId: string;
  username: string | null;
  pageName: string | null;
}

/** What Meta calls each kind of file it sends. */
export type InstagramAttachmentType = "image" | "video" | "audio" | "file";

/** A quick reply: its `payload` comes back when the person taps it. */
export interface InstagramQuickReply {
  title: string;
  payload: string;
}

/** A button of a button template that opens a link. */
export interface InstagramLinkButton {
  title: string;
  url: string;
}

/** A message as Meta takes it, without who it goes to. A file is a URL that
 *  Meta fetches. */
export type InstagramSendable =
  | { kind: "text"; text: string; quickReplies?: InstagramQuickReply[] }
  | { kind: "file"; type: InstagramAttachmentType; url: string }
  /** The big ❤ (`like_heart`). */
  | { kind: "heart" }
  /** A button template. */
  | { kind: "links"; text: string; buttons: InstagramLinkButton[] };

/** Where a file of a send is until it leaves: a URL that Meta fetches. */
export type InstagramFileSource = { url: string };

/** A reaction to a message of the person's (`mid`): ❤, or none to take it
 *  back. */
export interface InstagramReactionOutgoing {
  kind: "reaction";
  mid: string;
  react: boolean;
}

/** What waits in the queue: a message, kept as the raw message, or a reaction,
 *  kept on its row of the queue (it is no message of the chat). */
export type InstagramOutgoing =
  | ((
      | Exclude<InstagramSendable, { kind: "file" }>
      | {
          kind: "file";
          type: InstagramAttachmentType;
          source: InstagramFileSource;
        }
    ) & {
      /** Meta's id of the message it answers. */
      replyToMid?: string;
    })
  | InstagramReactionOutgoing;

/** A comment as Meta tells it when it is asked: what an older webhook did not
 *  say. */
export interface InstagramCommentDetails {
  text: string | null;
  /** Of who wrote it. */
  username: string | null;
  authorId: string | null;
  mediaId: string | null;
  productType: string | null;
  parentId: string | null;
}

/** What Meta tells about a person who wrote. The picture's URL expires. */
export interface InstagramProfile {
  name: string | null;
  username: string | null;
  pictureUrl: string | null;
}

/** The account's own profile, as people see it. The picture's URL expires. */
export interface InstagramOwnProfile {
  name: string | null;
  username: string | null;
  biography: string | null;
  pictureUrl: string | null;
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
  /** The code of the login with Facebook for the token of its configuration:
   *  a system user's, which does not expire (graph.facebook.com). Works once. */
  exchangeLogin(code: string): Promise<string>;
  /** The code of Instagram's own login (graph.instagram.com) for a token of 60
   *  days, and the account it is of. `redirectUri` is the one the login was
   *  opened with. */
  exchangeInstagramLogin(
    code: string,
    redirectUri: string,
  ): Promise<{ token: string; instagramId: string; username: string }>;
  /** The permissions of a token of the login with Facebook, as Meta lists
   *  them. Empty when Meta lists none: then nothing is known. */
  loginScopes(token: string): Promise<string[]>;
  /** The professional accounts that a login's token reaches: the ones given
   *  to its system user, and the ones linked to the Pages given to it. */
  listLoginAccounts(token: string): Promise<InstagramLoginAccount[]>;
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
    message: InstagramSendable,
    replyToMid: string | null,
  ): Promise<string>;
  /** Reacts with ❤ to a message (`mid`) of the chat with `to`, or takes the
   *  reaction back. Meta returns no id for it. */
  react(
    access: InstagramAccess,
    to: string,
    mid: string,
    react: boolean,
  ): Promise<void>;
  markSeen(access: InstagramAccess, to: string): Promise<void>;
  profile(access: InstagramAccess, person: string): Promise<InstagramProfile>;
  /** The account's own profile: its name, username, biography and photo. */
  ownProfile(access: InstagramAccess): Promise<InstagramOwnProfile>;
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
  mention(
    access: InstagramAccess,
    mediaId: string,
    commentId: string | null,
  ): Promise<InstagramMentionDetails>;
  /** A comment on a post of the account. */
  comment(
    access: InstagramAccess,
    commentId: string,
  ): Promise<InstagramCommentDetails>;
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
