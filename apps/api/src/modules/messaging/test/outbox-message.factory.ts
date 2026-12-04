import {
  OutboxMessage,
  type OutboxMessageProps,
} from "@modules/messaging/domain/entity/outbox-message.entity";

let sequence = 0;

export function makeOutboxMessage(
  overrides: Partial<OutboxMessageProps> = {},
): OutboxMessage {
  sequence += 1;
  return new OutboxMessage({
    id: `outbox-${sequence}`,
    deviceId: "device-1",
    chatId: `chat-${sequence}`,
    idempotencyKey: `key-${sequence}`,
    requestHash: "hash",
    source: "mcp",
    toJid: "99@lid",
    type: "text",
    content: { text: "oi" },
    isFirstContact: false,
    status: "PENDING",
    failureReason: null,
    expiresAt: new Date("2025-01-02"),
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    ...overrides,
  });
}
