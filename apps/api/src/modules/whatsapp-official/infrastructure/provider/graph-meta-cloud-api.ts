import { createHmac, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { inject, injectable } from "tsyringe";
import { z } from "zod";
import { DI_TOKENS } from "@core/container/tokens";
import { env } from "@core/config";
import type {
  IMetaCloudApi,
  MetaBusinessProfile,
  MetaDownload,
  MetaHealth,
  MetaPhoneNumber,
  MetaRecipient,
  MetaSendResult,
  MetaTemplatesPage,
  MetaToken,
  MetaUpload,
} from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import type { OfficialOutgoing } from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const REQUEST_TIMEOUT_MS = 20_000;
const MEDIA_TIMEOUT_MS = 180_000;
const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;
const PAGE_SIZE = 100;
/** Nobody has so many numbers in one account. */
const MAX_PHONE_PAGES = 10;

/** Where Meta keeps the files. The token goes with the request, so it never goes
 *  anywhere else, whatever the answer says. */
const MEDIA_HOSTS = [
  ".fbsbx.com",
  ".fbcdn.net",
  ".facebook.com",
  ".whatsapp.net",
];

/** The request did not even leave. */
const NOT_SENT = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

const id = z.union([z.string(), z.number()]).transform(String);

const errorSchema = z.object({
  error: z.object({
    code: z.number().nullish(),
    message: z.string().nullish(),
    error_data: z.object({ details: z.string().nullish() }).nullish(),
  }),
});

const tokenSchema = z.object({
  data: z.object({
    is_valid: z.boolean().default(false),
    app_id: id.nullish(),
    expires_at: z.number().nullish(),
    scopes: z.array(z.string()).default([]),
    granular_scopes: z
      .array(z.object({ scope: z.string(), target_ids: z.array(id).nullish() }))
      .default([]),
  }),
});

const idsSchema = z.object({ data: z.array(z.object({ id })) });
const clientBusinessSchema = z.object({ client_business_id: id.nullish() });
/** Meta's answer to a token that may not read the object: the account is
 *  simply not reachable this way. */
const NO_PERMISSION = new Set([10, 100, 200]);

const exchangeSchema = z.object({ access_token: z.string().min(1) });

const phoneSchema = z.object({
  id,
  display_phone_number: z.string(),
  verified_name: z.string().nullish(),
  quality_rating: z.string().nullish(),
});

const cursorSchema = z
  .object({
    cursors: z.object({ after: z.string().nullish() }).nullish(),
    // Only there when there is another page.
    next: z.string().nullish(),
  })
  .nullish();

const phonesSchema = z.object({
  data: z.array(phoneSchema),
  paging: cursorSchema,
});

const healthSchema = phoneSchema.extend({
  health_status: z
    .object({
      can_send_message: z.string(),
      entities: z
        .array(
          z.object({
            errors: z
              .array(z.object({ error_code: z.number().nullish() }))
              .nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
});

const sentSchema = z.object({
  contacts: z
    .array(
      z.object({ wa_id: z.string().nullish(), user_id: z.string().nullish() }),
    )
    .nullish(),
  messages: z.array(z.object({ id: z.string() })).min(1),
});

const templatesSchema = z.object({
  data: z.array(
    z.object({
      id,
      name: z.string(),
      language: z.string(),
      category: z.string(),
      status: z.string(),
      quality_score: z.object({ score: z.string().nullish() }).nullish(),
      rejected_reason: z.string().nullish(),
      parameter_format: z.string().nullish(),
      components: z.array(z.unknown()).default([]),
    }),
  ),
  paging: cursorSchema,
});

const nextCursor = (paging: z.infer<typeof cursorSchema>): string | null =>
  (paging?.next && paging.cursors?.after) || null;

const toPhone = (data: z.infer<typeof phoneSchema>): MetaPhoneNumber => ({
  id: data.id,
  displayPhoneNumber: data.display_phone_number,
  verifiedName: data.verified_name ?? null,
  qualityRating: data.quality_rating ?? null,
});

interface Request {
  method?: "GET" | "POST" | "DELETE";
  path: string;
  query?: Record<string, string>;
  json?: unknown;
  /** A body that is already built, with its headers. */
  raw?: { body: Readable; headers: Record<string, string> };
}

/** Talks to graph.facebook.com. */
@injectable()
export class GraphMetaCloudApi implements IMetaCloudApi {
  constructor(
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async inspectToken(token: string): Promise<MetaToken> {
    // Meta only takes the token to inspect in the URL, which nothing here logs.
    const appToken = `${env.META_APP_ID}|${env.META_APP_SECRET}`;
    const { data } = await this.call(tokenSchema, appToken, {
      path: "debug_token",
      query: { input_token: token },
    });
    return {
      isValid: data.is_valid,
      appId: data.app_id ?? null,
      expiresAt: data.expires_at ? new Date(data.expires_at * 1000) : null,
      scopes: data.scopes,
      targets: Object.fromEntries(
        data.granular_scopes.flatMap(({ scope, target_ids }) =>
          target_ids ? [[scope, target_ids]] : [],
        ),
      ),
    };
  }

  async exchangeLogin(code: string): Promise<string> {
    // The secret goes in the URL, as Meta wants it, which nothing here logs.
    const appToken = `${env.META_APP_ID}|${env.META_APP_SECRET}`;
    const { access_token } = await this.call(exchangeSchema, appToken, {
      path: "oauth/access_token",
      query: {
        client_id: env.META_APP_ID ?? "",
        client_secret: env.META_APP_SECRET ?? "",
        code,
      },
    });
    return access_token;
  }

  async listGrantedAccounts(token: string): Promise<string[]> {
    const read = (path: string): Promise<string[]> =>
      this.call(idsSchema, token, {
        path,
        query: { fields: "id", limit: String(PAGE_SIZE) },
      })
        .then(({ data }) => data.map((account) => account.id))
        .catch((error: unknown): string[] => {
          if (
            error instanceof MetaApiError &&
            error.metaCode !== null &&
            NO_PERMISSION.has(error.metaCode)
          ) {
            return [];
          }
          throw error;
        });
    const ids = await read("me/assigned_whatsapp_business_accounts");
    const { client_business_id: business } = await this.call(
      clientBusinessSchema,
      token,
      { path: "me", query: { fields: "client_business_id" } },
    ).catch((): z.infer<typeof clientBusinessSchema> => ({}));
    if (business) {
      ids.push(
        ...(await read(`${business}/owned_whatsapp_business_accounts`)),
        ...(await read(`${business}/client_whatsapp_business_accounts`)),
      );
    }
    return [...new Set(ids)];
  }

  async listPhoneNumbers(
    token: string,
    wabaId: string,
  ): Promise<MetaPhoneNumber[]> {
    const phones: MetaPhoneNumber[] = [];
    let after: string | null = null;
    for (let page = 0; page < MAX_PHONE_PAGES; page++) {
      const result: z.infer<typeof phonesSchema> = await this.call(
        phonesSchema,
        token,
        {
          path: `${wabaId}/phone_numbers`,
          query: {
            fields: "id,display_phone_number,verified_name,quality_rating",
            limit: String(PAGE_SIZE),
            ...(after === null ? {} : { after }),
          },
        },
      );
      phones.push(...result.data.map(toPhone));
      after = nextCursor(result.paging);
      if (after === null) break;
    }
    return phones;
  }

  async subscribe(token: string, wabaId: string): Promise<void> {
    await this.call(z.unknown(), token, {
      method: "POST",
      path: `${wabaId}/subscribed_apps`,
    });
  }

  async unsubscribe(token: string, wabaId: string): Promise<void> {
    await this.call(z.unknown(), token, {
      method: "DELETE",
      path: `${wabaId}/subscribed_apps`,
    });
  }

  async getHealth(token: string, phoneNumberId: string): Promise<MetaHealth> {
    const data = await this.call(healthSchema, token, {
      path: phoneNumberId,
      query: {
        fields:
          "id,display_phone_number,verified_name,quality_rating,health_status",
      },
    });
    const health = data.health_status;
    return {
      ...toPhone(data),
      canSend:
        health?.can_send_message === "BLOCKED" ||
        health?.can_send_message === "LIMITED"
          ? health.can_send_message
          : "AVAILABLE",
      errorCode:
        health?.entities
          ?.flatMap((entity) => entity.errors ?? [])
          .find((error) => error.error_code)?.error_code ?? null,
    };
  }

  async send(
    token: string,
    phoneNumberId: string,
    to: MetaRecipient,
    message: OfficialOutgoing,
    reference: string,
  ): Promise<MetaSendResult> {
    const sent = await this.call(sentSchema, token, {
      method: "POST",
      path: `${phoneNumberId}/messages`,
      json: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        ...(to.phone === undefined
          ? { recipient: to.bsuid }
          : { to: to.phone }),
        biz_opaque_callback_data: reference,
        ...message,
      },
    });
    const contact = sent.contacts?.[0];
    return {
      waMessageId: sent.messages[0]!.id,
      phone: contact?.wa_id ?? null,
      bsuid: contact?.user_id ?? null,
    };
  }

  async markRead(
    token: string,
    phoneNumberId: string,
    waMessageId: string,
  ): Promise<void> {
    await this.call(z.unknown(), token, {
      method: "POST",
      path: `${phoneNumberId}/messages`,
      json: {
        messaging_product: "whatsapp",
        status: "read",
        message_id: waMessageId,
      },
    });
  }

  async uploadMedia(
    token: string,
    phoneNumberId: string,
    file: MetaUpload,
  ): Promise<string> {
    const boundary = `pingo-${randomUUID()}`;
    const field = (name: string, value: string): string =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    // Percent-encoded, so a name can never end its header.
    const fileName = encodeURIComponent(file.fileName);
    const head = Buffer.from(
      field("messaging_product", "whatsapp") +
        field("type", file.mimeType) +
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
        `Content-Type: ${file.mimeType}\r\n\r\n`,
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    // Piece by piece: a file of 100 MB never sits in memory.
    async function* body(): AsyncGenerator<Buffer> {
      yield head;
      let received = 0;
      for await (const chunk of file.body as AsyncIterable<Buffer>) {
        received += chunk.length;
        if (received > file.sizeBytes) break;
        yield chunk;
      }
      if (received !== file.sizeBytes) {
        throw new BadRequestError("The file does not have the announced size");
      }
      yield tail;
    }
    const uploaded = await this.call(z.object({ id }), token, {
      method: "POST",
      path: `${phoneNumberId}/media`,
      raw: {
        body: Readable.from(body()),
        headers: {
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Content-Length": String(head.length + file.sizeBytes + tail.length),
        },
      },
    });
    return uploaded.id;
  }

  async getBusinessProfile(
    token: string,
    phoneNumberId: string,
  ): Promise<MetaBusinessProfile> {
    const { data } = await this.call(
      z.object({
        data: z
          .array(
            z.object({
              about: z.string().nullish(),
              profile_picture_url: z.string().nullish(),
            }),
          )
          .default([]),
      }),
      token,
      {
        path: `${phoneNumberId}/whatsapp_business_profile`,
        query: { fields: "about,profile_picture_url" },
      },
    );
    const [profile] = data;
    return {
      about: profile?.about || null,
      pictureUrl: profile?.profile_picture_url || null,
    };
  }

  async downloadPicture(url: string): Promise<MetaDownload> {
    this.assertMediaUrl(url);
    const response = await this.fetch(url, {}, MEDIA_TIMEOUT_MS);
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      if (response.status >= 500 || response.status === 429) {
        throw new MetaUnreachableError(true);
      }
      // Expired: the URL lasts only a while.
      throw new MetaApiError(null, `HTTP ${response.status}`);
    }
    return {
      body: Readable.fromWeb(response.body as ReadableStream),
      mimeType:
        response.headers.get("content-type") ?? "application/octet-stream",
    };
  }

  async downloadMedia(
    token: string,
    phoneNumberId: string,
    mediaId: string,
  ): Promise<MetaDownload> {
    const {
      url,
      mime_type: mimeType,
      file_size: size,
    } = await this.call(
      z.object({
        url: z.string().url(),
        mime_type: z.string().default("application/octet-stream"),
        file_size: z.coerce.number().default(0),
      }),
      token,
      {
        path: mediaId,
        query: { phone_number_id: phoneNumberId },
      },
    );
    if (size > MAX_DOWNLOAD_BYTES) {
      throw new BadRequestError(
        "The file is too large",
        undefined,
        ErrorCodes.MEDIA_TOO_LARGE,
      );
    }
    this.assertMediaUrl(url);
    const response = await this.fetch(
      url,
      { headers: { Authorization: `Bearer ${token}` } },
      MEDIA_TIMEOUT_MS,
    );
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      // Only for now: the file may still be there.
      if (response.status >= 500 || response.status === 429) {
        throw new MetaUnreachableError(true);
      }
      throw new MetaApiError(null, `HTTP ${response.status}`);
    }
    return {
      body: Readable.fromWeb(response.body as ReadableStream),
      mimeType,
    };
  }

  async listTemplates(
    token: string,
    wabaId: string,
    cursor: string | null,
  ): Promise<MetaTemplatesPage> {
    const { data, paging } = await this.call(templatesSchema, token, {
      path: `${wabaId}/message_templates`,
      query: {
        fields:
          "id,name,language,category,status,quality_score,rejected_reason,parameter_format,components",
        limit: String(PAGE_SIZE),
        ...(cursor === null ? {} : { after: cursor }),
      },
    });
    return {
      templates: data.map((template) => ({
        id: template.id,
        name: template.name,
        language: template.language,
        category: template.category,
        status: template.status,
        quality: template.quality_score?.score ?? null,
        // Meta says NONE when it was not rejected.
        rejectedReason:
          template.rejected_reason === "NONE"
            ? null
            : (template.rejected_reason ?? null),
        parameterFormat: template.parameter_format ?? "POSITIONAL",
        components: template.components,
      })),
      nextCursor: nextCursor(paging),
    };
  }

  private async call<S extends z.ZodTypeAny>(
    schema: S,
    token: string,
    { method = "GET", path, query, json, raw }: Request,
  ): Promise<z.output<S>> {
    const url = new URL(
      `${env.META_GRAPH_BASE_URL}/${env.META_GRAPH_API_VERSION}/${path}`,
    );
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, value);
    }
    // A token that leaks is useless without our secret, if the app asks for it.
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
          ...raw?.headers,
        },
        ...(json === undefined ? {} : { body: JSON.stringify(json) }),
        ...(raw && { body: raw.body, duplex: "half" }),
      },
      raw ? MEDIA_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
    );
    const usage = response.headers.get("x-business-use-case-usage");
    if (usage && !response.ok) {
      this.logger.warn({ status: response.status, usage }, "Meta usage");
    }

    // With a body that is not JSON, something between us and Meta answered.
    const body: unknown = await response.json().catch(() => {
      throw new MetaUnreachableError(true);
    });
    if (!response.ok) {
      const parsed = errorSchema.safeParse(body);
      if (!parsed.success) throw new MetaUnreachableError(true);
      const { code = null, message, error_data } = parsed.data.error;
      const error = new MetaApiError(
        code,
        error_data?.details ?? message ?? null,
      );
      // A failure of theirs that the catalog does not know is not a refusal.
      if (response.status >= 500 && error.reason === "unknown_error") {
        throw new MetaUnreachableError(true);
      }
      throw error;
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new MetaUnreachableError(true);
    return parsed.data as z.output<S>;
  }

  private async fetch(
    url: URL | string,
    init: object,
    timeoutMs: number,
  ): Promise<Response> {
    try {
      return await fetch(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const cause = (error as { cause?: { code?: unknown } }).cause;
      if (cause instanceof BadRequestError) throw cause;
      const code = typeof cause?.code === "string" ? cause.code : "";
      throw new MetaUnreachableError(!NOT_SENT.has(code));
    }
  }

  private assertMediaUrl(value: string): void {
    const { protocol, hostname, origin } = new URL(value);
    if (origin === new URL(env.META_GRAPH_BASE_URL).origin) return;
    const isMeta =
      protocol === "https:" &&
      MEDIA_HOSTS.some((host) => hostname.endsWith(host));
    if (isMeta) return;
    this.logger.error({ hostname }, "Meta gave the URL of an unknown host");
    throw new MetaUnreachableError(true);
  }
}
