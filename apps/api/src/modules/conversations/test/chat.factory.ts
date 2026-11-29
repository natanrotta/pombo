import {
  Chat,
  type ChatProps,
} from "@modules/conversations/domain/entity/chat.entity";
import {
  ChatMessage,
  type ChatMessageProps,
} from "@modules/conversations/domain/entity/chat-message.entity";

let sequence = 0;

export const makeChat = (overrides: Partial<ChatProps> = {}): Chat => {
  const jid = overrides.jid ?? "ana@lid";
  return new Chat({
    deviceId: "device-1",
    jid,
    phone: null,
    name: null,
    isGroup: jid.endsWith("@g.us"),
    lastMessageAt: new Date("2025-01-01"),
    lastInboundAt: new Date("2025-01-01"),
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
    chatJid: "ana@lid",
    waMessageId: `WA${sequence}`,
    senderName: "Ana",
    fromMe: false,
    status: null,
    type: "text",
    hasMedia: false,
    content: { text: "oi" },
    sentAt: new Date("2025-01-01"),
    ...overrides,
  };
};

export const makeChatMessage = (
  overrides: Partial<ChatMessageProps> = {},
): ChatMessage => new ChatMessage(makeChatMessageProps(overrides));
