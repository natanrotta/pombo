import { createHmac } from "node:crypto";
import { pipeline, Readable, Transform } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { inject, injectable } from "tsyringe";
import { z } from "zod";
import { env } from "@core/config";
import { DI_TOKENS } from "@core/container/tokens";
import type {
  IInstagramGraphApi,
  InstagramAccess,
  InstagramAccount,
  InstagramLoginAccount,
  InstagramCommentDetails,
  InstagramDownload,
  InstagramMentionDetails,
  InstagramPostMedia,
  InstagramOwnProfile,
  InstagramProfile,
  InstagramSendable,
} from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import {
  InstagramApiError,
  InstagramPageAccessError,
  InstagramPageNotFoundError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const REQUEST_TIMEOUT_MS = 20_000;
/** How much of Meta's own error text a log line keeps. */
const META_MESSAGE_MAX = 300;
const MEDIA_TIMEOUT_MS = 180_000;
const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;

/** Where Meta keeps the files of Instagram. Their URLs are signed, so no token
 *  goes with them. */
const MEDIA_HOSTS = [
  ".fbsbx.com",
  ".fbcdn.net",
  ".cdninstagram.com",
  ".facebook.com",
  ".instagram.com",
];

/** The request did not even leave. */
const NOT_SENT = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

const id = z.union([z.string(), z.number()]).transform(String);

const mediaSchema = z.object({
  media_type: z.string().nullish(),
  media_url: z.string().nullish(),
  thumbnail_url: z.string().nullish(),
});
const MEDIA_FIELDS = "media_type,media_url,thumbnail_url";
/** A CDN may send the file from another of Meta's hosts. */
const MAX_REDIRECTS = 3;

const errorSchema = z.object({
  error: z.object({
    code: z.number().nullish(),
    error_subcode: z.number().nullish(),
    message: z.string().nullish(),
  }),
});

const accountSchema = z.object({ id, username: z.string() });
const assignedSchema = z.object({ data: z.array(accountSchema) });
const tokenSchema = z.object({
  data: z.object({
    is_valid: z.boolean().default(false),
    app_id: id.nullish(),
    expires_at: z.number().nullish(),
    data_access_expires_at: z.number().nullish(),
  }),
});
const pagesSchema = z.object({
  data: z.array(
    z.object({
      id: id.nullish(),
      access_token: z.string().nullish(),
      instagram_business_account: z.object({ id }).nullish(),
    }),
  ),
});
const loginPagesSchema = z.object({
  data: z.array(
    z.object({
      name: z.string().nullish(),
      instagram_business_account: z
        .object({ id, username: z.string().nullish() })
        .nullish(),
    }),
  ),
});
const exchangedSchema = z.object({ access_token: z.string().min(1) });
const scopesSchema = z.object({
  data: z.object({ scopes: z.array(z.string()).default([]) }),
});
/** The Page of the Instagram account, or that there is none. */
const PAGE_TTL_MS = 60 * 60 * 1000;
/**
 * Meta only calls about an account whose Page is subscribed too, and the Page's edge has names of its own: these are the ones
 * it shares with the Instagram fields.
 */
const PAGE_WEBHOOK_FIELDS: readonly string[] = [
  "messages",
  "messaging_postbacks",
  "message_reactions",
];

interface Page {
  id: string | null;
  token: string;
}
const sentSchema = z.object({
  message_id: z.string(),
  recipient_id: id.nullish(),
});

interface Request {
  method?: "GET" | "POST" | "DELETE";
  path: string;
  query?: Record<string, string>;
  json?: unknown;
}

/** Talks to graph.facebook.com about Instagram, with the token of a login
 *  with Facebook. */
@injectable()
export class GraphInstagramApi implements IInstagramGraphApi {
  /** By the token's hash and the account: never the token itself as a key. */
  private readonly pages = new Map<
    string,
    { page: Page | null; until: number }
  >();

  constructor(
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async inspect(token: string, instagramId: string): Promise<InstagramAccount> {
    const username = await this.findAccount(token, instagramId);
    if (username === null) throw new InstagramApiError(10, null, null);
    return { username, expiresAt: await this.expiryOf(token) };
  }

  async exchangeLogin(code: string): Promise<string> {
    // The secret goes in the URL, as Meta wants it, which nothing here logs.
    const appToken = `${env.META_APP_ID}|${env.META_APP_SECRET}`;
    const { access_token } = await this.call(exchangedSchema, appToken, {
      path: "oauth/access_token",
      query: {
        client_id: env.META_APP_ID ?? "",
        client_secret: env.META_APP_SECRET ?? "",
        code,
      },
    });
    return access_token;
  }

  async loginScopes(token: string): Promise<string[]> {
    // Meta only takes the token to inspect in the URL, which nothing here logs.
    const appToken = `${env.META_APP_ID}|${env.META_APP_SECRET}`;
    const { data } = await this.call(scopesSchema, appToken, {
      path: "debug_token",
      query: { input_token: token },
    });
    return data.scopes;
  }

  async listLoginAccounts(token: string): Promise<InstagramLoginAccount[]> {
    // A system user is given the accounts themselves, their Pages, or both.
    const pages = await this.call(loginPagesSchema, token, {
      path: "me/accounts",
      query: {
        fields: "name,instagram_business_account{id,username}",
        limit: "100",
      },
    });
    const assigned = await this.call(assignedSchema, token, {
      path: "me/assigned_instagram_accounts",
      query: { fields: "id,username", limit: "100" },
    });
    const accounts = new Map<string, InstagramLoginAccount>();
    for (const { id: instagramId, username } of assigned.data) {
      accounts.set(instagramId, { instagramId, username, pageName: null });
    }
    // The Page's name says which account it is: it wins.
    for (const { name, instagram_business_account: ig } of pages.data) {
      if (!ig) continue;
      accounts.set(ig.id, {
        instagramId: ig.id,
        username: ig.username ?? accounts.get(ig.id)?.username ?? null,
        pageName: name ?? null,
      });
    }
    return [...accounts.values()];
  }

  async subscribe(access: InstagramAccess, fields: string[]): Promise<void> {
    await this.call(z.unknown(), access.token, {
      method: "POST",
      path: `${access.instagramId}/subscribed_apps`,
      query: { subscribed_fields: fields.join(",") },
    });
    // Without a Page to subscribe, Meta would never call about the account.
    const page = await this.page(access);
    if (!page?.id) throw new InstagramPageNotFoundError();
    try {
      await this.call(z.unknown(), page.token, {
        method: "POST",
        path: `${page.id}/subscribed_apps`,
        query: { subscribed_fields: PAGE_WEBHOOK_FIELDS.join(",") },
      });
    } catch (error) {
      if (
        error instanceof InstagramApiError &&
        error.reason === "permission_missing"
      ) {
        throw new InstagramPageAccessError();
      }
      throw error;
    }
  }

  async unsubscribe(access: InstagramAccess): Promise<void> {
    await this.call(z.unknown(), access.token, {
      method: "DELETE",
      path: `${access.instagramId}/subscribed_apps`,
    });
    const page = await this.page(access);
    if (!page?.id) return;
    await this.call(z.unknown(), page.token, {
      method: "DELETE",
      path: `${page.id}/subscribed_apps`,
    });
  }

  async refreshToken(
    token: string,
  ): Promise<{ token: string; expiresAt: Date | null }> {
    // The secret goes in the URL, as Meta wants it, which nothing here logs.
    const appToken = `${env.META_APP_ID}|${env.META_APP_SECRET}`;
    const { access_token: next } = await this.call(exchangedSchema, appToken, {
      path: "oauth/access_token",
      query: {
        grant_type: "fb_exchange_token",
        client_id: env.META_APP_ID ?? "",
        client_secret: env.META_APP_SECRET ?? "",
        fb_exchange_token: token,
      },
    });
    // One that cannot be inspected is not saved over the one that works.
    return { token: next, expiresAt: await this.expiryOf(next, true) };
  }

  async send(
    access: InstagramAccess,
    to: string,
    message: InstagramSendable,
    replyToMid: string | null,
  ): Promise<string> {
    const sent = await this.call(sentSchema, access.token, {
      method: "POST",
      path: `${access.instagramId}/messages`,
      json: {
        recipient: { id: to },
        message: toMetaMessage(message),
        ...(replyToMid === null ? {} : { reply_to: { mid: replyToMid } }),
      },
    });
    return sent.message_id;
  }

  async react(
    access: InstagramAccess,
    to: string,
    mid: string,
    react: boolean,
  ): Promise<void> {
    await this.call(z.unknown(), access.token, {
      method: "POST",
      path: `${access.instagramId}/messages`,
      json: {
        recipient: { id: to },
        // Instagram has one reaction: ❤, which it calls `love`.
        ...(react
          ? {
              sender_action: "react",
              payload: { message_id: mid, reaction: "love" },
            }
          : { sender_action: "unreact", payload: { message_id: mid } }),
      },
    });
  }

  async markSeen(access: InstagramAccess, to: string): Promise<void> {
    await this.call(z.unknown(), access.token, {
      method: "POST",
      path: `${access.instagramId}/messages`,
      json: { recipient: { id: to }, sender_action: "mark_seen" },
    });
  }

  /**
   * Who wrote to the account. Meta answers it only to the token of the
   * Facebook Page linked to the account: the user's token is exchanged for
   * it, when the Page is theirs.
   */
  async profile(
    access: InstagramAccess,
    person: string,
  ): Promise<InstagramProfile> {
    const token = (await this.page(access))?.token ?? access.token;
    const data = await this.call(
      z.object({
        name: z.string().nullish(),
        username: z.string().nullish(),
        profile_pic: z.string().nullish(),
      }),
      token,
      { path: person, query: { fields: "name,username,profile_pic" } },
    );
    return {
      name: data.name ?? null,
      username: data.username ?? null,
      pictureUrl: data.profile_pic ?? null,
    };
  }

  /** The Page linked to the account and its token, among the Pages of the
   *  token's owner. None when the token is a Page's already, or the owner was
   *  not given that Page: then the token itself is used. */
  private async page(access: InstagramAccess): Promise<Page | null> {
    const key = `${createHmac("sha256", "page-token").update(access.token).digest("hex")}:${access.instagramId}`;
    const cached = this.pages.get(key);
    if (cached && cached.until > Date.now()) return cached.page;
    let page: Page | null = null;
    try {
      const pages = await this.call(pagesSchema, access.token, {
        path: "me/accounts",
        query: {
          fields: "id,access_token,instagram_business_account",
          limit: "100",
        },
      });
      const found = pages.data.find(
        (item) => item.instagram_business_account?.id === access.instagramId,
      );
      page = found?.access_token
        ? { id: found.id ?? null, token: found.access_token }
        : null;
    } catch (error) {
      // A Page's own token cannot list Pages. Meta down or busy is raised,
      // and never kept: it says nothing of the Page.
      if (!(error instanceof InstagramApiError) || error.canRetry) throw error;
    }
    this.pages.set(key, { page, until: Date.now() + PAGE_TTL_MS });
    return page;
  }

  async ownProfile(access: InstagramAccess): Promise<InstagramOwnProfile> {
    const data = await this.call(
      z.object({
        name: z.string().nullish(),
        username: z.string().nullish(),
        biography: z.string().nullish(),
        profile_picture_url: z.string().nullish(),
      }),
      access.token,
      {
        path: access.instagramId,
        query: { fields: "name,username,biography,profile_picture_url" },
      },
    );
    return {
      name: data.name || null,
      username: data.username || null,
      biography: data.biography || null,
      pictureUrl: data.profile_picture_url || null,
    };
  }

  async comment(
    access: InstagramAccess,
    commentId: string,
  ): Promise<InstagramCommentDetails> {
    const data = await this.call(
      z.object({
        text: z.string().nullish(),
        username: z.string().nullish(),
        from: z
          .object({ id: id.nullish(), username: z.string().nullish() })
          .nullish(),
        media: z
          .object({ id, media_product_type: z.string().nullish() })
          .nullish(),
        parent_id: id.nullish(),
      }),
      access.token,
      {
        path: commentId,
        query: {
          fields:
            "text,username,from{id,username},media{id,media_product_type},parent_id",
        },
      },
    );
    return {
      text: data.text ?? null,
      username: data.from?.username ?? data.username ?? null,
      authorId: data.from?.id ?? null,
      mediaId: data.media?.id ?? null,
      productType: data.media?.media_product_type ?? null,
      parentId: data.parent_id ?? null,
    };
  }

  async media(
    access: InstagramAccess,
    mediaId: string,
  ): Promise<InstagramPostMedia> {
    const data = await this.call(mediaSchema, access.token, {
      path: mediaId,
      query: { fields: MEDIA_FIELDS },
    });
    return toPostMedia(data);
  }

  async mentionedMedia(
    access: InstagramAccess,
    mediaId: string,
  ): Promise<InstagramPostMedia> {
    const data = await this.call(
      z.object({ mentioned_media: mediaSchema }),
      access.token,
      {
        path: access.instagramId,
        query: {
          fields: `mentioned_media.media_id(${mediaId}){${MEDIA_FIELDS}}`,
        },
      },
    );
    return toPostMedia(data.mentioned_media);
  }

  async download(url: string): Promise<InstagramDownload> {
    let response = await this.fetchMedia(url);
    // Each hop is checked like the first URL: only Meta's own hosts.
    for (let hop = 0; isRedirect(response.status); hop++) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (location === null || hop >= MAX_REDIRECTS) {
        throw new InstagramApiError(null, null, "redirect");
      }
      response = await this.fetchMedia(
        new URL(location, response.url || url).href,
      );
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      if (response.status >= 500 || response.status === 429) {
        throw new InstagramUnreachableError(true);
      }
      // Expired: the URL of a file lasts only a while.
      throw new InstagramApiError(null, null, `HTTP ${response.status}`);
    }
    const size = Number(response.headers.get("content-length") ?? 0);
    if (size > MAX_DOWNLOAD_BYTES) {
      await response.body.cancel();
      throw new BadRequestError(
        "The file is too large",
        undefined,
        ErrorCodes.MEDIA_TOO_LARGE,
      );
    }
    let received = 0;
    // The header can be missing: the bytes are what counts.
    const capped = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        received += chunk.length;
        if (received > MAX_DOWNLOAD_BYTES) {
          done(new InstagramApiError(null, null, "too large"));
          return;
        }
        done(null, chunk);
      },
    });
    return {
      // `pipeline` passes an error of the source (an abort) on to the reader.
      body: pipeline(
        Readable.fromWeb(response.body as ReadableStream),
        capped,
        () => undefined,
      ),
      mimeType:
        response.headers.get("content-type") ?? "application/octet-stream",
    };
  }

  async privateReply(
    access: InstagramAccess,
    commentId: string,
    text: string,
  ): Promise<{ mid: string; person: string | null }> {
    const sent = await this.call(sentSchema, access.token, {
      method: "POST",
      path: `${access.instagramId}/messages`,
      json: { recipient: { comment_id: commentId }, message: { text } },
    });
    return { mid: sent.message_id, person: sent.recipient_id ?? null };
  }

  async replyToComment(
    access: InstagramAccess,
    commentId: string,
    text: string,
  ): Promise<string> {
    const created = await this.call(z.object({ id }), access.token, {
      method: "POST",
      path: `${commentId}/replies`,
      json: { message: text },
    });
    return created.id;
  }

  async replyToMention(
    access: InstagramAccess,
    mediaId: string,
    commentId: string | null,
    text: string,
  ): Promise<string> {
    const created = await this.call(z.object({ id }), access.token, {
      method: "POST",
      path: `${access.instagramId}/mentions`,
      query: {
        media_id: mediaId,
        ...(commentId === null ? {} : { comment_id: commentId }),
        message: text,
      },
    });
    return created.id;
  }

  async mention(
    access: InstagramAccess,
    mediaId: string,
    commentId: string | null,
  ): Promise<InstagramMentionDetails> {
    if (commentId !== null) {
      const data = await this.call(
        z.object({
          mentioned_comment: z.object({
            text: z.string().nullish(),
            timestamp: z.string().nullish(),
            username: z.string().nullish(),
          }),
        }),
        access.token,
        {
          path: access.instagramId,
          query: {
            fields: `mentioned_comment.comment_id(${commentId}){text,timestamp,username}`,
          },
        },
      );
      const { text, timestamp, username } = data.mentioned_comment;
      return {
        text: text ?? null,
        username: username ?? null,
        permalink: null,
        occurredAt: timestamp ? new Date(timestamp) : null,
      };
    }
    const data = await this.call(
      z.object({
        mentioned_media: z.object({
          caption: z.string().nullish(),
          username: z.string().nullish(),
          permalink: z.string().nullish(),
          timestamp: z.string().nullish(),
        }),
      }),
      access.token,
      {
        path: access.instagramId,
        query: {
          fields: `mentioned_media.media_id(${mediaId}){caption,username,permalink,timestamp}`,
        },
      },
    );
    const media = data.mentioned_media;
    return {
      text: media.caption ?? null,
      username: media.username ?? null,
      permalink: media.permalink ?? null,
      occurredAt: media.timestamp ? new Date(media.timestamp) : null,
    };
  }

  async permalink(
    access: InstagramAccess,
    mediaId: string,
  ): Promise<string | null> {
    const data = await this.call(
      z.object({ permalink: z.string().nullish() }),
      access.token,
      { path: mediaId, query: { fields: "permalink" } },
    );
    return data.permalink ?? null;
  }

  /** The username, or null when the token does not reach the account. */
  private async findAccount(
    token: string,
    instagramId: string,
  ): Promise<string | null> {
    // A token of a login lists what it was given. Any other one has to read the
    // account itself, which Meta only allows to who manages it.
    const assigned = await this.call(assignedSchema, token, {
      path: "me/assigned_instagram_accounts",
      query: { fields: "id,username" },
    }).catch(() => null);
    const found = assigned?.data.find((account) => account.id === instagramId);
    if (found) return found.username;
    const account = await this.call(accountSchema, token, {
      path: instagramId,
      query: { fields: "id,username" },
    });
    return account.id === instagramId ? account.username : null;
  }

  /**
   * When the token stops working: the earliest of its own end and of the end
   * of its access to data, which only a new login extends. Null when neither
   * ends. It has to come from our app, whose secret signs the webhooks. Meta
   * does not document that every kind of token can be inspected: unless
   * `strict`, one that cannot still reads the account, and its subscription
   * then shows whose app it is.
   */
  private async expiryOf(token: string, strict = false): Promise<Date | null> {
    const appToken = `${env.META_APP_ID}|${env.META_APP_SECRET}`;
    const inspected = await this.call(tokenSchema, appToken, {
      path: "debug_token",
      query: { input_token: token },
    }).catch((error: unknown) => {
      if (!strict && error instanceof InstagramApiError) return null;
      throw error;
    });
    if (!inspected) return null;
    const { data } = inspected;
    if (!data.is_valid || data.app_id !== env.META_APP_ID) {
      throw new InstagramApiError(190, null, null);
    }
    // Meta says 0 for what never ends.
    const ends = [data.expires_at, data.data_access_expires_at].filter(
      (seconds): seconds is number => Boolean(seconds),
    );
    return ends.length > 0 ? new Date(Math.min(...ends) * 1000) : null;
  }

  private async call<S extends z.ZodTypeAny>(
    schema: S,
    token: string,
    { method = "GET", path, query, json }: Request,
  ): Promise<z.output<S>> {
    const url = new URL(
      `${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}/${path}`,
    );
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, value);
    }
    url.searchParams.set(
      "appsecret_proof",
      createHmac("sha256", env.META_APP_SECRET ?? "")
        .update(token)
        .digest("hex"),
    );
    const response = await this.fetch(
      url,
      {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(json === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(json === undefined ? {} : { body: JSON.stringify(json) }),
      },
      REQUEST_TIMEOUT_MS,
    );
    const usage = response.headers.get("x-business-use-case-usage");
    if (usage && !response.ok) {
      this.logger.warn({ status: response.status, usage }, "Meta usage");
    }

    // With a body that is not JSON, something between us and Meta answered.
    const body: unknown = await response.json().catch(() => {
      throw new InstagramUnreachableError(true);
    });
    if (!response.ok) {
      const parsed = errorSchema.safeParse(body);
      if (!parsed.success) throw new InstagramUnreachableError(true);
      const { code = null, error_subcode = null, message } = parsed.data.error;
      const error = new InstagramApiError(code, error_subcode, message ?? null);
      // Meta's own words: the reason alone does not say which permission.
      this.logger.warn(
        {
          status: response.status,
          method,
          path,
          code,
          subcode: error_subcode,
          reason: error.reason,
          meta: message?.slice(0, META_MESSAGE_MAX) ?? null,
        },
        "Meta refused an Instagram call",
      );
      // A failure of theirs that the catalog does not know is not a refusal.
      if (response.status >= 500 && error.reason === "unknown_error") {
        throw new InstagramUnreachableError(true);
      }
      throw error;
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new InstagramUnreachableError(true);
    return parsed.data as z.output<S>;
  }

  private fetchMedia(url: string): Promise<Response> {
    this.assertMediaUrl(url);
    return this.fetch(url, { redirect: "manual" }, MEDIA_TIMEOUT_MS);
  }

  private async fetch(
    url: URL | string,
    init: object,
    timeoutMs: number,
  ): Promise<Response> {
    try {
      return await fetch(url, {
        redirect: "error",
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const cause = (error as { cause?: { code?: unknown } }).cause;
      const code = typeof cause?.code === "string" ? cause.code : "";
      throw new InstagramUnreachableError(!NOT_SENT.has(code));
    }
  }

  /** The URL comes in a webhook. Anything but Meta's own hosts is refused, so a
   *  forged message can never make Pingo fetch something else. */
  private assertMediaUrl(value: string): void {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new InstagramApiError(null, null, "invalid URL");
    }
    const isMeta =
      parsed.protocol === "https:" &&
      MEDIA_HOSTS.some((host) => parsed.hostname.endsWith(host));
    if (isMeta) return;
    this.logger.error(
      { hostname: parsed.hostname },
      "Instagram gave the URL of an unknown host",
    );
    throw new InstagramApiError(null, null, "unknown host");
  }
}

const isRedirect = (status: number): boolean =>
  status === 301 ||
  status === 302 ||
  status === 303 ||
  status === 307 ||
  status === 308;

/** The `message` of Meta's Send API for Instagram. */
function toMetaMessage(message: InstagramSendable): unknown {
  switch (message.kind) {
    case "text":
      return {
        text: message.text,
        ...(message.quickReplies && {
          quick_replies: message.quickReplies.map(({ title, payload }) => ({
            content_type: "text",
            title,
            payload,
          })),
        }),
      };
    case "file":
      return {
        attachment: { type: message.type, payload: { url: message.url } },
      };
    case "heart":
      return { attachment: { type: "like_heart" } };
    case "links":
      return {
        attachment: {
          type: "template",
          payload: {
            template_type: "button",
            text: message.text,
            buttons: message.buttons.map(({ title, url }) => ({
              type: "web_url",
              url,
              title,
            })),
          },
        },
      };
  }
}

const toPostMedia = (
  data: z.output<typeof mediaSchema>,
): InstagramPostMedia => ({
  mediaType: data.media_type ?? null,
  mediaUrl: data.media_url ?? null,
  thumbnailUrl: data.thumbnail_url ?? null,
});
