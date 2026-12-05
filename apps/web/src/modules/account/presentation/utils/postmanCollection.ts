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
  method: "GET" | "POST" | "DELETE";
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

const DEVICE = ["devices", "{{deviceId}}"];
const MESSAGE = [...DEVICE, "messages", "{{messageId}}"];
const INTERACTION = [...DEVICE, "interactions", "{{interactionId}}"];
/** Postman writes a new value for each request. */
const IDEMPOTENCY_KEY = { key: "Idempotency-Key", value: "{{$guid}}" };

function url(segments: string[]): PostmanUrl {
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
    request: { method: "GET", header: [], url: url(segments), description },
  };
}

function post(
  name: string,
  segments: string[],
  body: unknown,
  {
    headers = [],
    description,
  }: {
    headers?: PostmanRequest["header"];
    description?: string;
  } = {},
): PostmanItem {
  return {
    name,
    request: {
      method: "POST",
      header: [...jsonHeader, ...headers],
      url: url(segments),
      ...(description && { description }),
      body: {
        mode: "raw",
        raw: JSON.stringify(body, null, 2),
        options: { raw: { language: "json" } },
      },
    },
  };
}

/** A send: a new Idempotency-Key each time, so a retry never sends twice. */
const send = (
  name: string,
  message: unknown,
  to: unknown = { chatId: "{{chatId}}" },
) =>
  post(
    name,
    [...DEVICE, "messages"],
    { to, message },
    {
      headers: [IDEMPOTENCY_KEY],
    },
  );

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
        'Public Pingo API (/api/v1), the same for WhatsApp, WhatsApp Official and Instagram devices. Set the `token` variable to your `pgo_` API token and `deviceId` to a device id. A chat is named by its `chatId` (any device) or, on WhatsApp, by its `chatJid`; a new conversation by a `phone` (E.164, e.g. 5548999999999). "List devices" says what each device can send and do (`capabilities`): anything else is refused with CHANNEL_NOT_SUPPORTED. A file is sent by uploading it first ("Upload a file") and putting its `id` in `media`. The same `Idempotency-Key` never sends twice.',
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
      { key: "chatId", value: "", type: "string" },
      { key: "chatJid", value: "", type: "string" },
      { key: "messageId", value: "", type: "string" },
      { key: "mediaId", value: "", type: "string" },
      { key: "templateId", value: "", type: "string" },
      { key: "interactionId", value: "", type: "string" },
      { key: "contactId", value: "", type: "string" },
      { key: "tagId", value: "", type: "string" },
    ],
    item: [
      {
        name: "Devices",
        item: [
          get(
            "List devices",
            ["devices"],
            "The devices the token can use, their status, and what each can do (`capabilities`).",
          ),
          get(
            "Get updates",
            [...DEVICE, "updates"],
            "What happened since `?cursor=`: keep the returned `cursor` for the next call. `?waitSeconds=` (up to 20) waits for something new.",
          ),
        ],
      },
      {
        name: "Chats",
        item: [
          post("List chats", [...DEVICE, "chats", "list"], { limit: 50 }),
          post("List messages", [...DEVICE, "chats", "messages"], {
            chatId: "{{chatId}}",
          }),
          post("Search messages", [...DEVICE, "chats", "search"], {
            query: "invoice",
          }),
          post(
            "Mark as read",
            [...DEVICE, "chats", "read"],
            { chatId: "{{chatId}}" },
            { description: "Needs the `send` scope: the other side sees it." },
          ),
        ],
      },
      {
        name: "Messages",
        item: [
          send("Send text", { type: "text", text: "Hello from Pingo" }),
          send(
            "Send text to a phone",
            { type: "text", text: "Hello from Pingo" },
            { phone: "{{phone}}" },
          ),
          send("Send a file", {
            type: "document",
            media: { id: "{{mediaId}}" },
            fileName: "document.pdf",
            caption: "Optional caption",
          }),
          send("Send a location", {
            type: "location",
            location: {
              latitude: -23.5614,
              longitude: -46.6559,
              name: "Office",
            },
          }),
          send("Send a contact card", {
            type: "contacts",
            contacts: [{ name: "Ana", phones: ["5511999999999"] }],
          }),
          send("Send reply buttons (official)", {
            type: "buttons",
            text: "Can I confirm your booking for Saturday?",
            buttons: [
              { id: "yes", title: "Confirm" },
              { id: "change", title: "Change the time" },
            ],
          }),
          send("Send a list (official)", {
            type: "list",
            text: "Which service do you want?",
            buttonText: "See services",
            sections: [
              {
                title: "Hair",
                rows: [
                  { id: "cut", title: "Haircut", description: "40 min" },
                  { id: "color", title: "Coloring", description: "2 h" },
                ],
              },
            ],
          }),
          send("Send a link button (official)", {
            type: "cta_url",
            text: "Your order is on its way.",
            buttonText: "Track it",
            url: "https://example.com/order",
          }),
          send("Send template", {
            type: "template",
            templateId: "{{templateId}}",
            variables: { "body.1": "Ana" },
          }),
          get(
            "Get message",
            MESSAGE,
            "Where a send is, by the `messageId` it returned. 202 never meant delivered.",
          ),
          post(
            "React",
            [...MESSAGE, "reactions"],
            { emoji: "👍" },
            {
              headers: [IDEMPOTENCY_KEY],
              description: '`""` takes the reaction back.',
            },
          ),
          {
            name: "Delete",
            request: {
              method: "DELETE",
              header: [],
              url: url([...MESSAGE]),
              description:
                "`?for=me` (default) deletes it only in Pingo, with its file (204). `?for=everyone`, where the channel can and only for one of ours from the last 60 hours, is queued like a send (202): follow it with Get message.",
            },
          },
          get(
            "Download its file",
            [...MESSAGE, "media"],
            "The file of a message, as a download. Its declared type is in `X-Media-Type`.",
          ),
        ],
      },
      {
        name: "Media",
        item: [
          {
            name: "Upload a file",
            request: {
              method: "POST",
              header: [
                { key: "Content-Type", value: "application/pdf" },
                // Optional, and URL-encoded.
                { key: "X-File-Name", value: "document.pdf" },
              ],
              url: url(["media"]),
              description:
                "Needs the `send` scope. The body is the file itself, and `Content-Type` is its MIME type. `X-File-Name` is optional and URL-encoded. Postman sends `Content-Length`, which is required. Put the returned `id` in the `media` of a message, from any device of the account, for 24 hours.",
              body: { mode: "file", file: { src: "" } },
            },
          },
        ],
      },
      {
        name: "Templates",
        item: [
          get(
            "List templates",
            [...DEVICE, "templates"],
            "Devices with `templates`. Send only the ones with `canSend`, and fill in all of their `variables`.",
          ),
        ],
      },
      {
        name: "Interactions",
        item: [
          post(
            "List comments and mentions",
            [...DEVICE, "interactions", "list"],
            {
              limit: 50,
            },
          ),
          get("Get one", INTERACTION, "Devices with `comments` (Instagram)."),
          post(
            "Reply",
            [...INTERACTION, "reply"],
            { kind: "PUBLIC", text: "Thank you!" },
            {
              headers: [IDEMPOTENCY_KEY],
              description:
                "`PUBLIC` answers under the comment; `PRIVATE` sends one direct message, once, within 7 days. Idempotency-Key is required.",
            },
          ),
          post("Hide", [...INTERACTION, "hide"], { hidden: true }),
        ],
      },
      {
        name: "Contacts",
        item: [
          post(
            "Import contacts",
            ["contacts", "import"],
            {
              contacts: [
                { name: "Ana", email: "ana@example.com", tags: ["Lead"] },
                { phone: "5548999999999", country: "BR" },
              ],
            },
            {
              description:
                "Needs the `contacts` scope. Up to 500 lines, each with an email or a phone. A contact that exists (same email, else same phone) is filled, never duplicated: sending the same list again is safe. Missing tags are created, up to 20 per import.",
            },
          ),
          post("List contacts", ["contacts", "list"], { limit: 50 }),
          post("Tag contacts", ["contacts", "tag"], {
            contactIds: ["{{contactId}}"],
            action: "addTag",
            tagId: "{{tagId}}",
          }),
          get(
            "List tags",
            ["tags"],
            "The account's tags, with how many contacts each has.",
          ),
        ],
      },
    ],
  };
}
