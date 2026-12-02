import type { DeviceType } from "./devices.js";

/** Every kind of message a channel may send. Which ones each channel sends
 *  today is in `CHANNEL_CAPABILITIES`. */
export const CHANNEL_SEND_TYPES = [
  "text",
  "image",
  "audio",
  "video",
  "document",
  "template",
  "reaction",
] as const;

export type ChannelSendType = (typeof CHANNEL_SEND_TYPES)[number];

/** What one type of device can do. The API refuses what is not here, the
 *  dashboard hides it, and the MCP describes it. */
export interface ChannelCapabilities {
  /** The kinds of message it sends. */
  send: readonly ChannelSendType[];
  /** Quotes a message of the same chat. */
  quote: boolean;
  /** Reacts to a message of the same chat. */
  react: boolean;
  /** Takes a sent message back for everybody. */
  deleteForEveryone: boolean;
  /** Sends the read receipts of a chat. */
  markRead: boolean;
  /** Hours after the person's last message during which anything but a
   *  template can be sent. `null`: no window. */
  serviceWindowHours: number | null;
  /** Sends Meta's approved templates. */
  templates: boolean;
  /** Has group chats. */
  groups: boolean;
  /** Comments and mentions arrive as messages of a chat. */
  comments: boolean;
  /** Writing first to somebody is limited per day. */
  firstContactLimit: boolean;
  /** How a tool names a chat: WhatsApp's `jid`, or Pingo's `id`. */
  chatKey: "jid" | "id";
}

export const CHANNEL_CAPABILITIES: Readonly<
  Record<DeviceType, ChannelCapabilities>
> = {
  WHATSAPP: {
    send: ["text", "image", "audio", "video", "document", "reaction"],
    quote: true,
    react: true,
    deleteForEveryone: false,
    markRead: true,
    serviceWindowHours: null,
    templates: false,
    groups: true,
    comments: false,
    firstContactLimit: true,
    chatKey: "jid",
  },
  WHATSAPP_OFFICIAL: {
    send: ["text", "image", "audio", "document", "template"],
    quote: true,
    react: false,
    deleteForEveryone: false,
    markRead: true,
    serviceWindowHours: 24,
    templates: true,
    groups: false,
    comments: false,
    firstContactLimit: false,
    chatKey: "id",
  },
  INSTAGRAM: {
    send: ["text", "image"],
    quote: true,
    react: false,
    deleteForEveryone: false,
    markRead: true,
    serviceWindowHours: 24,
    templates: false,
    groups: false,
    comments: true,
    firstContactLimit: false,
    chatKey: "id",
  },
};

export const canChannelSend = (
  type: DeviceType,
  messageType: ChannelSendType,
): boolean => CHANNEL_CAPABILITIES[type].send.includes(messageType);
