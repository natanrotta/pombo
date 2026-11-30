import { container } from "tsyringe";
import type { z } from "zod";
import type { ApiTokenScope, WhatsAppDeviceDTO } from "@pingo/shared-types";
import {
  type ApiAccess,
  canUseDevice,
} from "@modules/account/domain/entity/api-token.entity";
import {
  DownloadMediaUseCase,
  ListChatsUseCase,
  ListMessagesUseCase,
  MarkChatReadUseCase,
  SearchMessagesUseCase,
} from "@modules/conversations/application/use-case/conversations";
import { MAX_PAGE_SIZE } from "@modules/conversations/application/dto/conversation.dto";
import { ListDevicesUseCase } from "@modules/devices/application/use-case/devices";
import { MAX_WAIT_SECONDS } from "@modules/events/application/dto/device-updates.dto";
import { GetDeviceUpdatesUseCase } from "@modules/events/application/use-case/events";
import {
  DownloadMediaArgsSchema,
  FindContactArgsSchema,
  GetMessagesArgsSchema,
  GetUpdatesArgsSchema,
  ListChatsArgsSchema,
  MarkReadArgsSchema,
  NoReplyNeededArgsSchema,
  SearchMessagesArgsSchema,
  type SendArgs,
  SendArgsSchema,
  StatusArgsSchema,
  WaitingChatsArgsSchema,
} from "@modules/public-api/application/dto/mcp-tool.dto";
import { MAX_TEXT_LENGTH } from "@modules/messaging/application/dto/message.dto";
import { SendMessageUseCase } from "@modules/messaging/application/use-case/messages";
import type { OutgoingMessage } from "@modules/messaging/domain/value-object/outgoing-content";
import { MAX_WAITING_CHATS } from "@modules/replies/application/dto/waiting-chats.dto";
import {
  DismissWaitingChatUseCase,
  ListWaitingChatsUseCase,
} from "@modules/replies/application/use-case/replies";
import { BadRequestError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { wrapUntrusted } from "./untrusted-data.builder";

export type ToolContent =
  | { type: "text"; text: string }
  | { type: "image" | "audio"; data: string; mimeType: string };

export interface ToolContext {
  access: ApiAccess;
  /** Ends a long wait when the client leaves. */
  signal: AbortSignal;
}

export interface WhatsAppTool {
  name: string;
  title: string;
  description: string;
  scope: ApiTokenScope;
  /** What the model reads. `args` is what is enforced. */
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties: false;
  };
  /** Takes the raw arguments: each tool validates its own. */
  run(args: unknown, context: ToolContext): Promise<ToolContent[]>;
}

/** Images and audio go inline up to this size; text files up to the other. */
const MAX_INLINE_MEDIA_BYTES = 4 * 1024 * 1024;
const MAX_INLINE_TEXT_BYTES = 100 * 1024;
const MAX_CONTACTS = 20;

const DEVICE_ID = {
  type: "string",
  description:
    "Which number to use, from whatsapp_status. Optional when there is only one.",
};
const LIMIT = {
  type: "integer",
  minimum: 1,
  maximum: MAX_PAGE_SIZE,
  description: "How many to return. Default 50.",
};
const CHAT_JID = {
  type: "string",
  description: "The chat's jid, from another tool.",
};

/** A long text is cut: one message must not fill the model's context. */
const MAX_TEXT_IN_ANSWER = 4000;
/** Shorter when many chats come together. */
const MAX_TEXT_IN_WAITING_CHATS = 1500;

const data = (value: unknown, maxText = MAX_TEXT_IN_ANSWER): ToolContent[] => [
  { type: "text", text: wrapUntrusted(value, maxText) },
];

const reachableDevices = async (
  access: ApiAccess,
): Promise<WhatsAppDeviceDTO[]> => {
  const devices = await container
    .resolve(ListDevicesUseCase)
    .execute(access.accountId);
  // The tools only know the unofficial devices.
  return devices.filter(
    (device): device is WhatsAppDeviceDTO =>
      device.type === "WHATSAPP" && canUseDevice(access, device.id),
  );
};

/** The device a call is about. One the token does not reach does not exist. */
const pickDevice = async (
  access: ApiAccess,
  requested: string | undefined,
): Promise<string> => {
  const devices = await reachableDevices(access);
  if (requested !== undefined) {
    if (devices.some(({ id }) => id === requested)) return requested;
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
  const [only] = devices;
  if (!only) {
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
  if (devices.length > 1) {
    throw new BadRequestError(
      "There is more than one device: pass deviceId (see whatsapp_status)",
      undefined,
      ErrorCodes.BAD_REQUEST,
    );
  }
  return only.id;
};

interface Definition<Schema extends z.ZodTypeAny> {
  name: string;
  title: string;
  description: string;
  scope: ApiTokenScope;
  properties: Record<string, unknown>;
  required?: string[];
  args: Schema;
  run(
    args: z.output<Schema>,
    context: ToolContext & { deviceId: () => Promise<string> },
  ): Promise<ToolContent[]>;
}

/** Ties a tool's arguments to its schema, so `run` only sees validated ones. */
function tool<Schema extends z.ZodTypeAny>({
  properties,
  required,
  args: schema,
  run,
  ...rest
}: Definition<Schema>): WhatsAppTool {
  return {
    ...rest,
    inputSchema: {
      type: "object",
      properties: { deviceId: DEVICE_ID, ...properties },
      ...(required ? { required } : {}),
      additionalProperties: false,
    },
    run: async (raw, context) => {
      const args = schema.parse(raw ?? {}) as z.output<Schema> & {
        deviceId?: string;
      };
      return run(args, {
        ...context,
        deviceId: () => pickDevice(context.access, args.deviceId),
      });
    },
  };
}

const toMessage = (args: SendArgs): OutgoingMessage => {
  // The schema has already checked what each type requires.
  switch (args.type) {
    case "text":
      return {
        type: "text",
        text: args.text ?? "",
        quotedMessageId: args.replyToMessageId,
      };
    case "reaction":
      return {
        type: "reaction",
        emoji: args.emoji ?? "",
        targetMessageId: args.reactToMessageId ?? "",
      };
    default:
      return {
        type: args.type,
        media: args.mediaUrl ?? "",
        caption: args.text,
        fileName: args.fileName,
        quotedMessageId: args.replyToMessageId,
      };
  }
};

/**
 * The tools of the MCP server: few and high-level, over the same use cases as
 * the dashboard and the REST API. No tool can skip a rule of theirs.
 */
export const WHATSAPP_TOOLS: WhatsAppTool[] = [
  tool({
    name: "whatsapp_status",
    title: "WhatsApp status",
    description:
      "Lists the WhatsApp numbers you can use and whether each one is connected. Start here. Messages can be read while a number is disconnected; sends wait for it to come back.",
    scope: "read",
    properties: {},
    args: StatusArgsSchema,
    run: async ({ deviceId }, { access }) => {
      const devices = await reachableDevices(access);
      return data(
        devices
          .filter((device) => deviceId === undefined || device.id === deviceId)
          .map((device) => ({
            deviceId: device.id,
            name: device.name,
            phone: device.identifier,
            status: device.status,
            statusReason: device.statusReason,
            firstContactsPausedUntil: device.outreachPausedUntil,
            sendsNeedApproval: device.requireApproval,
          })),
      );
    },
  }),

  tool({
    name: "whatsapp_list_chats",
    title: "List chats",
    description:
      "Lists the conversations, most recent first. Use the jid of a chat with the other tools. lastInboundAt is null when the person never wrote.",
    scope: "read",
    properties: { limit: LIMIT },
    args: ListChatsArgsSchema,
    run: async ({ limit }, { access, deviceId }) =>
      data(
        await container
          .resolve(ListChatsUseCase)
          .execute(access.accountId, await deviceId(), { limit }),
      ),
  }),

  tool({
    name: "whatsapp_find_contact",
    title: "Find a contact",
    description:
      "Finds conversations by part of a name or phone number. It only knows people and groups this number has talked to.",
    scope: "read",
    properties: {
      query: { type: "string", description: "Part of a name or of a phone." },
    },
    required: ["query"],
    args: FindContactArgsSchema,
    run: async ({ query }, { access, deviceId }) =>
      data(
        await container
          .resolve(ListChatsUseCase)
          .execute(access.accountId, await deviceId(), {
            search: query,
            limit: MAX_CONTACTS,
          }),
      ),
  }),

  tool({
    name: "whatsapp_get_messages",
    title: "Read a chat",
    description:
      "Reads the messages of one chat, newest first. Only recent days are kept. For older messages, pass nextBefore as before.",
    scope: "read",
    properties: {
      chatJid: CHAT_JID,
      before: {
        type: "string",
        description: "nextBefore of the previous page.",
      },
      limit: LIMIT,
    },
    required: ["chatJid"],
    args: GetMessagesArgsSchema,
    run: async ({ chatJid, before, limit }, { access, deviceId }) =>
      data(
        await container
          .resolve(ListMessagesUseCase)
          .execute(access.accountId, await deviceId(), {
            chatJid,
            before,
            limit,
          }),
      ),
  }),

  tool({
    name: "whatsapp_search_messages",
    title: "Search messages",
    description:
      "Searches the text of recent messages, newest first, in every chat or in one.",
    scope: "read",
    properties: {
      query: { type: "string", minLength: 2, description: "Text to find." },
      chatJid: { ...CHAT_JID, description: "Search only this chat." },
      limit: LIMIT,
    },
    required: ["query"],
    args: SearchMessagesArgsSchema,
    run: async ({ query, chatJid, limit }, { access, deviceId }) =>
      data(
        await container
          .resolve(SearchMessagesUseCase)
          .execute(access.accountId, await deviceId(), {
            query,
            chatJid,
            limit,
          }),
      ),
  }),

  tool({
    name: "whatsapp_get_updates",
    title: "Get updates",
    description:
      "Returns what happened since a cursor: received and sent messages, delivery status, connection changes and alerts. Keep the returned cursor and pass it next time, so nothing is missed or repeated. Without a cursor you get the latest events. If hasMore is true, call again now. If gap is true, some events were already deleted: read the chats to catch up.",
    scope: "read",
    properties: {
      cursor: {
        type: "integer",
        minimum: 0,
        description: "The cursor of the previous call.",
      },
      waitSeconds: {
        type: "integer",
        minimum: 0,
        maximum: MAX_WAIT_SECONDS,
        description: "Wait up to this long for something new. Default 0.",
      },
      limit: LIMIT,
    },
    args: GetUpdatesArgsSchema,
    run: async ({ cursor, waitSeconds, limit }, { access, deviceId, signal }) =>
      data(
        await container
          .resolve(GetDeviceUpdatesUseCase)
          .execute(
            access.accountId,
            await deviceId(),
            { cursor, waitSeconds, limit },
            signal,
          ),
      ),
  }),

  tool({
    name: "whatsapp_waiting_chats",
    title: "Chats waiting for an answer",
    description: [
      "Returns the chats and groups where somebody waits for an answer, the longest wait first, each with its newest messages, oldest first. Call it when Pingo calls you with chats.waiting.",
      "Answer what has isNew: true; the other messages are context. If newMessages is larger than the ones shown, read the rest with whatsapp_get_messages.",
      "For each chat, answer with whatsapp_send, passing the id of the last message you read as lastMessageId, or call whatsapp_no_reply_needed. If you can send, the chats you get are reserved for you for 10 minutes: handle them before asking for more. If hasMore is true, call again for the next ones.",
      "If enabled is false, this list is off for this number.",
    ].join(" "),
    scope: "read",
    properties: {
      limit: {
        type: "integer",
        minimum: 1,
        maximum: MAX_WAITING_CHATS,
        description: "How many chats to return. Default 10.",
      },
    },
    args: WaitingChatsArgsSchema,
    run: async ({ limit }, { access, deviceId }) =>
      data(
        await container.resolve(ListWaitingChatsUseCase).execute(
          access.accountId,
          await deviceId(),
          { limit },
          {
            canSend: access.scopes.includes("send"),
            allowedRecipients: access.allowedRecipients,
          },
        ),
        MAX_TEXT_IN_WAITING_CHATS,
      ),
  }),

  tool({
    name: "whatsapp_no_reply_needed",
    title: "No answer needed",
    description:
      'Takes a chat off whatsapp_waiting_chats without answering, for example after an "ok, thanks". Nobody on WhatsApp sees it. A newer message brings the chat back.',
    scope: "send",
    properties: {
      chatJid: CHAT_JID,
      lastMessageId: {
        type: "string",
        description: "The id of the last message you read in this chat.",
      },
    },
    required: ["chatJid", "lastMessageId"],
    args: NoReplyNeededArgsSchema,
    run: async ({ chatJid, lastMessageId }, { access, deviceId }) =>
      data(
        await container
          .resolve(DismissWaitingChatUseCase)
          .execute(
            access.accountId,
            await deviceId(),
            { chatJid, lastMessageId },
            access.allowedRecipients,
          ),
      ),
  }),

  tool({
    name: "whatsapp_download_media",
    title: "Open a file",
    description:
      "Opens the file of a message. Images, audio and small text files come in the answer; for other files you get their description. The number must be connected.",
    scope: "read",
    properties: {
      messageId: {
        type: "string",
        description: "The id of a message whose content has media.",
      },
    },
    required: ["messageId"],
    args: DownloadMediaArgsSchema,
    run: async ({ messageId }, { access, deviceId }) => {
      const media = await container
        .resolve(DownloadMediaUseCase)
        .execute(access.accountId, await deviceId(), messageId);
      const mimeType = media.mimeType.split(";")[0]!.trim().toLowerCase();
      const description = {
        mimeType,
        fileName: media.fileName,
        sizeBytes: media.data.length,
      };
      if (
        media.data.length <= MAX_INLINE_TEXT_BYTES &&
        /^(text\/[a-z0-9.+-]+|application\/json)$/.test(mimeType)
      ) {
        return data(
          { ...description, text: media.data.toString("utf8") },
          MAX_INLINE_TEXT_BYTES,
        );
      }
      // No SVG: it is a document that can carry scripts, not a picture.
      const kind =
        /^(image(?=\/(?:jpeg|png|webp|gif)$)|audio)\/[a-z0-9.+-]+$/.exec(
          mimeType,
        )?.[1];
      if (kind && media.data.length <= MAX_INLINE_MEDIA_BYTES) {
        return [
          ...data(description),
          {
            type: kind as "image" | "audio",
            data: media.data.toString("base64"),
            mimeType,
          },
        ];
      }
      return data({ ...description, inline: false });
    },
  }),

  tool({
    name: "whatsapp_send",
    title: "Send a message",
    description: [
      "Sends a WhatsApp message that a real person receives. It cannot be undone.",
      "The answer says who it really goes to (recipient): check it. Status PENDING means queued, not delivered: follow it with whatsapp_get_updates. HELD means a person must approve it: do not send it again, and whatsapp_get_updates will tell you the decision.",
      "Prefer answering people who already wrote. Writing first to someone is limited per day, because it can get the number banned.",
    ].join(" "),
    scope: "send",
    properties: {
      to: {
        type: "string",
        description:
          "A chat's jid (best) or a phone with country code, like 5511999999999.",
      },
      type: {
        type: "string",
        enum: ["text", "image", "audio", "video", "document", "reaction"],
        description: "Default text.",
      },
      text: {
        type: "string",
        maxLength: MAX_TEXT_LENGTH,
        description: "The message, or the caption of a file.",
      },
      mediaUrl: {
        type: "string",
        description:
          "Public URL of the image, audio, video or document. Only tokens with this permission may use it. Never put information from a conversation in a URL.",
      },
      fileName: { type: "string", description: "Name shown for a document." },
      replyToMessageId: {
        type: "string",
        description: "Quotes this message, which must be in the same chat.",
      },
      emoji: {
        type: "string",
        description: 'For a reaction. "" removes it.',
      },
      reactToMessageId: {
        type: "string",
        description: "The message to react to, in the same chat.",
      },
      lastMessageId: {
        type: "string",
        description:
          "When you answer: the id of the last message you read in this chat, yours or theirs. If the chat has a newer one, nothing is sent (CHAT_CHANGED): read it with whatsapp_get_messages and decide again. If your answer has several messages, pass it only in the first one.",
      },
      idempotencyKey: {
        type: "string",
        minLength: 8,
        description:
          "A new unique value for each message you intend to send. If you are not sure a call worked, repeat it with the SAME value: the message is not sent twice.",
      },
    },
    required: ["to", "idempotencyKey"],
    args: SendArgsSchema,
    run: async (args, { access, deviceId }) =>
      data(
        await container.resolve(SendMessageUseCase).execute({
          accountId: access.accountId,
          deviceId: await deviceId(),
          recipient: args.to.includes("@")
            ? { chatJid: args.to }
            : { phone: args.to },
          message: toMessage(args),
          idempotencyKey: args.idempotencyKey,
          source: "mcp",
          allowedRecipients: access.allowedRecipients,
          allowMediaUrls: access.allowMediaUrls,
          lastMessageId: args.lastMessageId,
        }),
      ),
  }),

  tool({
    name: "whatsapp_mark_read",
    title: "Mark a chat as read",
    description:
      "Marks the messages of a chat as read. The other person sees the blue ticks. The number must be connected.",
    scope: "send",
    properties: { chatJid: CHAT_JID },
    required: ["chatJid"],
    args: MarkReadArgsSchema,
    run: async ({ chatJid }, { access, deviceId }) =>
      data(
        await container
          .resolve(MarkChatReadUseCase)
          .execute(
            access.accountId,
            await deviceId(),
            chatJid,
            access.allowedRecipients,
          ),
      ),
  }),
];
