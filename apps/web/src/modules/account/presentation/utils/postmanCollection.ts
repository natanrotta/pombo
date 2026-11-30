/**
 * Builds a Postman Collection v2.1 for the public Pingo API (`/api/v1`) — the
 * surface an external integration drives with its `pgo_` token. Every request
 * inherits collection-level Bearer auth (`{{token}}`) and uses `{{baseUrl}}`,
 * `{{deviceId}}` and `{{phone}}` variables so the file is import-and-run.
 *
 * Client-side generated (no backend endpoint): the public surface is stable and
 * small, so a static generator is simpler than a served spec. Keep this in sync
 * with `apps/api/.../public-api.routes.ts` when public endpoints change.
 */

interface PostmanUrl {
  raw: string;
  host: string[];
  path: string[];
}

interface PostmanRequest {
  method: "GET" | "POST";
  header: { key: string; value: string }[];
  url: PostmanUrl;
  description?: string;
  body?:
    | {
        mode: "raw";
        raw: string;
        options: { raw: { language: "json" } };
      }
    /** The file itself, which is chosen in Postman. */
    | { mode: "file"; file: { src: string } };
}

interface PostmanItem {
  name: string;
  request?: PostmanRequest;
  item?: PostmanItem[];
}

export interface PostmanCollection {
  info: {
    name: string;
    schema: string;
    description: string;
  };
  auth: {
    type: "bearer";
    bearer: { key: string; value: string; type: "string" }[];
  };
  variable: { key: string; value: string; type?: "string" }[];
  item: PostmanItem[];
}

const jsonHeader = [{ key: "Content-Type", value: "application/json" }];

function url(...segments: string[]): PostmanUrl {
  return {
    raw: ["{{baseUrl}}", ...segments].join("/"),
    host: ["{{baseUrl}}"],
    path: segments,
  };
}

function get(
  name: string,
  segments: string[],
  description: string,
): PostmanItem {
  return {
    name,
    request: { method: "GET", header: [], url: url(...segments), description },
  };
}

const DEVICE = ["devices", "{{deviceId}}"];
const OFFICIAL_DEVICE = ["official", ...DEVICE];
/** Postman writes a new value for each request. */
const IDEMPOTENCY_KEY = { key: "Idempotency-Key", value: "{{$guid}}" };

function post(
  name: string,
  path: string,
  body: unknown,
  base: string[] = DEVICE,
  headers: PostmanRequest["header"] = [],
): PostmanItem {
  return {
    name,
    request: {
      method: "POST",
      header: [...jsonHeader, ...headers],
      url: url(...base, ...path.split("/")),
      body: {
        mode: "raw",
        raw: JSON.stringify(body, null, 2),
        options: { raw: { language: "json" } },
      },
    },
  };
}

function upload(
  name: string,
  path: string,
  headers: PostmanRequest["header"],
  description: string,
): PostmanItem {
  return {
    name,
    request: {
      method: "POST",
      header: headers,
      url: url(...OFFICIAL_DEVICE, path),
      description,
      body: { mode: "file", file: { src: "" } },
    },
  };
}

/**
 * @param baseUrl absolute public API base, e.g. `https://api.example.com/api/v1`
 *                — becomes the default of the `{{baseUrl}}` variable.
 */
export function buildPostmanCollection(baseUrl: string): PostmanCollection {
  return {
    info: {
      name: "Pingo API",
      schema:
        "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
      description:
        'Public Pingo API (/api/v1). Set the `token` variable to your `pgo_` API token, `deviceId` to a device id, `phone` to the recipient (E.164, e.g. 5548999999999) and `chatJid` to the `jid` of a chat from "List chats". The requests of the "Official" folder are for WhatsApp Official devices, which use `chatId` (the `id` of a chat) and `templateId` instead. To repeat a send safely, add an `Idempotency-Key` header: the same key never sends twice.',
    },
    auth: {
      type: "bearer",
      bearer: [{ key: "token", value: "{{token}}", type: "string" }],
    },
    variable: [
      { key: "baseUrl", value: baseUrl, type: "string" },
      { key: "token", value: "", type: "string" },
      { key: "deviceId", value: "", type: "string" },
      { key: "phone", value: "", type: "string" },
      { key: "chatJid", value: "", type: "string" },
      { key: "chatId", value: "", type: "string" },
      { key: "templateId", value: "", type: "string" },
      { key: "messageId", value: "", type: "string" },
    ],
    item: [
      {
        name: "Devices",
        item: [
          get(
            "List devices",
            ["devices"],
            "Lists the devices the token can use, and their status.",
          ),
          get(
            "Get updates",
            ["devices", "{{deviceId}}", "updates"],
            "What happened since `?cursor=`: keep the returned `cursor` for the next call. `?waitSeconds=` (up to 20) waits for something new.",
          ),
        ],
      },
      {
        name: "Conversations",
        item: [
          post("List chats", "chats/list", { limit: 50 }),
          post("List messages", "chats/messages", { chatJid: "{{chatJid}}" }),
          post("Search messages", "chats/search", { query: "invoice" }),
          post("Mark as read", "chats/read", { chatJid: "{{chatJid}}" }),
          get(
            "Download media",
            ["devices", "{{deviceId}}", "chats", "media", "{{messageId}}"],
            "The file of a stored message, by its `id`.",
          ),
        ],
      },
      {
        name: "Messages",
        item: [
          post("Send text", "send-text", {
            phone: "{{phone}}",
            message: "Hello from Pingo",
          }),
          post("Send to a chat", "send-chat", {
            chatJid: "{{chatJid}}",
            message: "Hello from Pingo",
          }),
          post("Send image", "send-image", {
            phone: "{{phone}}",
            image: "https://example.com/image.png",
            caption: "Optional caption",
          }),
          post("Send audio", "send-audio", {
            phone: "{{phone}}",
            audio: "https://example.com/audio.ogg",
          }),
          post("Send video", "send-video", {
            phone: "{{phone}}",
            video: "https://example.com/video.mp4",
            caption: "Optional caption",
          }),
          post("Send document", "send-document", {
            phone: "{{phone}}",
            document: "https://example.com/document.pdf",
            fileName: "document.pdf",
            caption: "Optional caption",
          }),
          get(
            "Get message status",
            ["messages", "{{messageId}}"],
            "The delivery status of a send, by the `messageId` it returned.",
          ),
        ],
      },
      {
        name: "Official",
        item: [
          get(
            "List templates",
            [...OFFICIAL_DEVICE, "templates"],
            "The templates of the device. Send only the ones with `canSend`, and fill in all of their `variables`.",
          ),
          post(
            "Send text",
            "messages",
            {
              to: { phone: "{{phone}}" },
              message: { type: "text", text: "Hello from Pingo" },
            },
            OFFICIAL_DEVICE,
            [IDEMPOTENCY_KEY],
          ),
          post(
            "Send template",
            "messages",
            {
              to: { phone: "{{phone}}" },
              message: {
                type: "template",
                templateId: "{{templateId}}",
                variables: { "body.1": "Ana" },
              },
            },
            OFFICIAL_DEVICE,
            [IDEMPOTENCY_KEY],
          ),
          upload(
            "Upload media",
            "media",
            [
              { key: "Content-Type", value: "application/pdf" },
              // Optional, and URL-encoded.
              { key: "X-File-Name", value: "document.pdf" },
            ],
            "Needs the `send` scope. The body is the file itself, and `Content-Type` is its MIME type. `X-File-Name` is optional and URL-encoded. Postman sends `Content-Length`, which is required. Put the returned `mediaId` in the `media` of a message: it only works from this device, for 30 days.",
          ),
          get(
            "Download media",
            [...OFFICIAL_DEVICE, "media", "{{messageId}}"],
            "Needs the `read` scope. The file of a message, by its `id`, as a download.",
          ),
          get(
            "Get message status",
            ["official", "messages", "{{messageId}}"],
            "The delivery status of a send, by the `messageId` it returned. `error` says why it failed.",
          ),
          post("List chats", "chats/list", { limit: 50 }, OFFICIAL_DEVICE),
          post(
            "List messages",
            "chats/messages",
            { chatId: "{{chatId}}" },
            OFFICIAL_DEVICE,
          ),
          post(
            "Mark as read",
            "chats/read",
            { chatId: "{{chatId}}" },
            OFFICIAL_DEVICE,
          ),
        ],
      },
    ],
  };
}
