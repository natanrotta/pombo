import type {
  ChatMessageDTO,
  ChatPreviewDTO,
  DeviceWebhooks,
  MessageTemplateDTO,
  OfficialDeviceDTO,
  WhatsAppDeviceDTO,
} from "@pingo/shared-types";

/** What the API answers, for the specs. */

const DATE = "2026-01-01T00:00:00.000Z";

const NO_WEBHOOKS: DeviceWebhooks = {
  onConnect: null,
  onDisconnect: null,
  onReceive: null,
  onMessageStatus: null,
  onSend: null,
  onAlert: null,
  onWaiting: null,
};

export const makeWhatsAppDevice = (
  overrides: Partial<WhatsAppDeviceDTO> = {},
): WhatsAppDeviceDTO => ({
  type: "WHATSAPP",
  id: "d1",
  name: "Vendas",
  identifier: null,
  status: "CONNECTED",
  statusReason: null,
  statusCode: null,
  statusChangedAt: null,
  resumeAt: null,
  phoneLastSeenAt: null,
  outreachPausedUntil: null,
  requireApproval: false,
  hasReceiveSecret: false,
  hasWaitingSecret: false,
  waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
  webhooks: NO_WEBHOOKS,
  lastConnectedAt: null,
  createdAt: DATE,
  updatedAt: DATE,
  ...overrides,
});

export const makeOfficialDevice = (
  overrides: Partial<OfficialDeviceDTO> = {},
): OfficialDeviceDTO => ({
  type: "WHATSAPP_OFFICIAL",
  id: "o1",
  name: "Oficial",
  identifier: "5511999990000",
  status: "ACTIVE",
  statusReason: null,
  statusChangedAt: DATE,
  wabaId: "1001",
  phoneNumberId: "2002",
  displayPhoneNumber: "+55 11 99999-0000",
  verifiedName: "Loja da Ana",
  qualityRating: "GREEN",
  tokenExpiresAt: null,
  firstWebhookAt: DATE,
  hasReceiveSecret: false,
  hasWaitingSecret: false,
  waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
  webhooks: NO_WEBHOOKS,
  createdAt: DATE,
  updatedAt: DATE,
  ...overrides,
});

export const makeChat = (
  overrides: Partial<ChatPreviewDTO> = {},
): ChatPreviewDTO => ({
  id: "c1",
  type: "WHATSAPP",
  deviceId: "d1",
  jid: "ana@lid",
  phone: "5511999990000",
  name: "Ana",
  isGroup: false,
  lastMessageAt: null,
  lastInboundAt: null,
  unreadCount: 0,
  windowClosesAt: null,
  lastMessage: null,
  ...overrides,
});

export const makeMessage = (
  overrides: Partial<ChatMessageDTO> = {},
): ChatMessageDTO => ({
  id: "m1",
  chatId: "c1",
  chatJid: "ana@lid",
  waMessageId: "WA",
  senderName: "Ana",
  fromMe: false,
  status: null,
  type: "text",
  content: { text: "oi" },
  source: null,
  sentAt: "2026-01-01T12:00:00Z",
  deliveredAt: null,
  readAt: null,
  playedAt: null,
  failedAt: null,
  error: null,
  ...overrides,
});

export const makeTemplate = (
  overrides: Partial<MessageTemplateDTO> = {},
): MessageTemplateDTO => ({
  id: "t1",
  name: "pedido_enviado",
  language: "pt_BR",
  category: "UTILITY",
  status: "APPROVED",
  quality: null,
  rejectedReason: null,
  canSend: true,
  header: null,
  headerMedia: null,
  body: "Oi {{1}}, seu pedido saiu.",
  footer: null,
  buttons: [],
  variables: [{ key: "body.1", component: "body", label: "1", example: "Ana" }],
  updatedAt: DATE,
  ...overrides,
});
