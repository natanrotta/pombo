import type {
  ContactDTO,
  TagWithCountDTO,
  ChatMessageDTO,
  ChatPreviewDTO,
  DeviceWebhooks,
  InstagramDeviceDTO,
  InstagramInteractionDTO,
  AccountTemplateDTO,
  MessageTemplateDTO,
  HistorySyncDTO,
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
  onWaiting: null,
  onComment: null,
  onMention: null,
};

/** A device whose own profile was never read. */
const NO_DEVICE_PROFILE = {
  name: null,
  about: null,
  refreshing: false,
  checkedAt: null,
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
  hasReceiveSecret: false,
  hasWaitingSecret: false,
  waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
  webhooks: NO_WEBHOOKS,
  lastConnectedAt: null,
  syncHistory: false,
  avatarUrl: null,
  profile: NO_DEVICE_PROFILE,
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
  avatarUrl: null,
  profile: NO_DEVICE_PROFILE,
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
  username: null,
  isGroup: false,
  lastMessageAt: null,
  lastInboundAt: null,
  unreadCount: 0,
  windowClosesAt: null,
  avatarUrl: null,
  lastMessage: null,
  waitingSince: null,
  hasPostMessages: false,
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
  editedAt: null,
  deletedAt: null,
  deletedScope: null,
  reactions: [],
  media: null,
  ...overrides,
});

export const makeInstagramDevice = (
  overrides: Partial<InstagramDeviceDTO> = {},
): InstagramDeviceDTO => ({
  type: "INSTAGRAM",
  id: "i1",
  name: "Loja no Instagram",
  identifier: "@loja.da.ana",
  instagramId: "17841400000000001",
  username: "loja.da.ana",
  status: "ACTIVE",
  statusReason: null,
  statusChangedAt: DATE,
  tokenExpiresAt: null,
  firstWebhookAt: DATE,
  hasReceiveSecret: false,
  hasWaitingSecret: false,
  waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
  webhooks: NO_WEBHOOKS,
  avatarUrl: null,
  profile: NO_DEVICE_PROFILE,
  createdAt: DATE,
  updatedAt: DATE,
  ...overrides,
});

export const makeInteraction = (
  overrides: Partial<InstagramInteractionDTO> = {},
): InstagramInteractionDTO => ({
  id: "ix1",
  deviceId: "i1",
  kind: "COMMENT",
  commentId: "c-100",
  mediaId: "m-100",
  parentId: null,
  username: "ana",
  text: "Quanto custa?",
  permalink: "https://www.instagram.com/p/abc/",
  occurredAt: "2026-01-01T12:00:00Z",
  canReplyInPublic: true,
  canReplyInPrivate: true,
  replies: [],
  messageId: "msg-c1",
  chatId: "chat-1",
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

export const makeAccountTemplate = (
  overrides: Partial<AccountTemplateDTO> = {},
): AccountTemplateDTO => ({
  ...makeTemplate(),
  metaTemplateId: "9001",
  wabaId: "100",
  deviceIds: ["o1"],
  recentSends: 0,
  ...overrides,
});

export const makeHistorySync = (
  overrides: Partial<HistorySyncDTO> = {},
): HistorySyncDTO => ({
  id: "s1",
  deviceId: "d1",
  deviceName: "Vendas",
  trigger: "MANUAL",
  status: "RUNNING",
  total: 10,
  done: 4,
  errorCode: null,
  createdAt: DATE,
  startedAt: DATE,
  finishedAt: null,
  ...overrides,
});

/** A key of the tag palette, not a color of the interface. */
const TAG_COLOR: TagWithCountDTO["color"] = "pink";

export const makeTag = (
  overrides: Partial<TagWithCountDTO> = {},
): TagWithCountDTO => ({
  id: "t1",
  label: "VIP",
  color: TAG_COLOR,
  contactCount: 10,
  ...overrides,
});

export const makeContact = (
  overrides: Partial<ContactDTO> = {},
): ContactDTO => ({
  id: "c1",
  name: "Ana Souza",
  email: "ana@exemplo.com",
  phone: {
    e164: "+5548991023381",
    country: "BR",
    nationalNumber: "48991023381",
  },
  tags: [],
  source: "MANUAL",
  createdAt: DATE,
  updatedAt: DATE,
  ...overrides,
});
