import {
  Chat,
  type ChatProps,
} from "@modules/conversations/domain/entity/chat.entity";
import {
  ChatMessage,
  type ChatMessageProps,
} from "@modules/conversations/domain/entity/chat-message.entity";

let sequence = 0;

/** Derived from the jid, so a chat and its messages agree without saying it. */
export const chatIdOf = (jid: string | null | undefined): string =>
  `chat-${jid ?? "official"}`;

export const makeChat = (overrides: Partial<ChatProps> = {}): Chat => {
  const jid = overrides.jid === undefined ? "ana@lid" : overrides.jid;
  return new Chat({
    id: chatIdOf(jid),
    type: "WHATSAPP",
    deviceId: "device-1",
    jid,
    phone: null,
    name: null,
    username: null,
    isGroup: jid?.endsWith("@g.us") ?? false,
    lastMessageAt: new Date("2025-01-01"),
    lastInboundAt: new Date("2025-01-01"),
    unreadCount: 0,
    windowClosesAt: null,
    ...overrides,
  });
};

/** The ids grow, as the order of the messages in one second does. */
export const makeChatMessageProps = (
  overrides: Partial<ChatMessageProps> = {},
): ChatMessageProps => {
  sequence += 1;
  return {
    id: `message-${String(sequence).padStart(6, "0")}`,
    deviceId: "device-1",
    chatId: chatIdOf(
      overrides.chatJid === undefined ? "ana@lid" : overrides.chatJid,
    ),
    chatJid: "ana@lid",
    waMessageId: `WA${sequence}`,
    senderName: "Ana",
    fromMe: false,
    status: null,
    type: "text",
    hasMedia: false,
    content: { text: "oi" },
    source: null,
    sentAt: new Date("2025-01-01"),
    deliveredAt: null,
    readAt: null,
    playedAt: null,
    failedAt: null,
    error: null,
    editedAt: null,
    deletedAt: null,
    deletedScope: null,
    reactions: [],
    media: null,
    ...overrides,
  };
};

export const makeChatMessage = (
  overrides: Partial<ChatMessageProps> = {},
): ChatMessage => new ChatMessage(makeChatMessageProps(overrides));
