/**
 * Test data factories — timestamp-suffixed so specs sharing the single
 * seeded account (see `patterns/e2e.md` § Database CRUD) never collide on a
 * unique constraint. Add a new factory here when a module ships its first
 * spec that needs one; never inline ad-hoc names in a spec that ≥2 tests
 * need (see `E-M1`).
 */

let sequence = 0;

/** `${prefix} ${timestamp}-${suffix}` — the generic unique-label helper. The
 *  suffix keeps two names built in the same millisecond (same test, or two
 *  workers) apart. */
export function uniqueName(prefix: string): string {
  sequence += 1;
  const suffix = `${sequence}${Math.random().toString(36).slice(2, 6)}`;
  return `${prefix} ${Date.now()}-${suffix}`;
}

export interface UniqueDeviceInput {
  name: string;
}

/** Device names are unique per account (`DEVICE_NAME_TAKEN`) — always
 *  timestamp them rather than reusing a fixed name across specs. */
export function createUniqueDevice(): UniqueDeviceInput {
  return { name: uniqueName("E2E Device") };
}

const NO_WEBHOOKS = {
  onConnect: null,
  onDisconnect: null,
  onReceive: null,
  onMessageStatus: null,
  onSend: null,
  onAlert: null,
  onWaiting: null,
  onComment: null,
  onMention: null,
};

/** An unofficial `GET /devices` item, for the specs that need a state the e2e backend
 *  cannot reach (it never connects to WhatsApp). */
export function createMockDevice<T extends { id: string; name: string }>(
  overrides: T,
) {
  return {
    type: "WHATSAPP",
    identifier: null,
    status: "DISCONNECTED",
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
    createdAt: "2026-02-01T12:00:00.000Z",
    updatedAt: "2026-02-01T12:00:00.000Z",
    ...overrides,
  };
}

/** An official `GET /devices` item. The e2e backend has no Meta app, so it can
 *  never have one. */
export function createMockOfficialDevice<
  T extends { id: string; name: string },
>(overrides: T) {
  return {
    type: "WHATSAPP_OFFICIAL",
    identifier: "5511999990000",
    status: "ACTIVE",
    statusReason: null,
    statusChangedAt: "2026-02-01T12:00:00.000Z",
    wabaId: "100200300",
    phoneNumberId: "400500600",
    displayPhoneNumber: "+55 11 99999-0000",
    verifiedName: "Loja da Ana",
    qualityRating: "GREEN",
    tokenExpiresAt: null,
    firstWebhookAt: "2026-02-01T12:00:00.000Z",
    hasReceiveSecret: false,
    hasWaitingSecret: false,
    waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
    webhooks: NO_WEBHOOKS,
    createdAt: "2026-02-01T12:00:00.000Z",
    updatedAt: "2026-02-01T12:00:00.000Z",
    ...overrides,
  };
}

/** An Instagram `GET /devices` item. The e2e backend has no Meta app, so it
 *  can never have one. */
export function createMockInstagramDevice<
  T extends { id: string; name: string },
>(overrides: T) {
  return {
    type: "INSTAGRAM",
    identifier: "@loja.da.ana",
    instagramId: "17841400000000001",
    username: "loja.da.ana",
    api: "INSTAGRAM",
    status: "ACTIVE",
    statusReason: null,
    statusChangedAt: "2026-02-01T12:00:00.000Z",
    tokenExpiresAt: null,
    firstWebhookAt: "2026-02-01T12:00:00.000Z",
    hasReceiveSecret: false,
    hasWaitingSecret: false,
    waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
    webhooks: NO_WEBHOOKS,
    createdAt: "2026-02-01T12:00:00.000Z",
    updatedAt: "2026-02-01T12:00:00.000Z",
    ...overrides,
  };
}

interface MockInteraction {
  id: string;
  deviceId: string;
  kind: "COMMENT" | "LIVE_COMMENT" | "MENTION";
  commentId: string | null;
  mediaId: string | null;
  parentId: string | null;
  username: string | null;
  text: string | null;
  permalink: string | null;
  isHidden: boolean;
  occurredAt: string;
  canReplyInPublic: boolean;
  canReplyInPrivate: boolean;
  canHide: boolean;
  replies: unknown[];
}

/** A comment or a mention of `POST /instagram/interactions/list`. */
export function createMockInteraction(
  overrides: Partial<MockInteraction> & { id: string; deviceId: string },
): MockInteraction & { text: string } {
  return {
    kind: "COMMENT",
    commentId: `comment-${overrides.id}`,
    mediaId: "media-1",
    parentId: null,
    username: "ana.souza",
    permalink: "https://www.instagram.com/p/e2e/",
    isHidden: false,
    occurredAt: "2026-03-10T13:00:00.000Z",
    canReplyInPublic: true,
    canReplyInPrivate: true,
    canHide: true,
    replies: [],
    ...overrides,
    text: overrides.text ?? "Quanto custa?",
  };
}

/** A `POST /chats/list` item. */
export function createMockChat<T extends { id: string; deviceId: string }>(
  overrides: T,
) {
  return {
    type: "WHATSAPP",
    jid: "ana@lid" as string | null,
    phone: "5511988880000" as string | null,
    name: "Ana Souza",
    username: null as string | null,
    isGroup: false,
    lastMessageAt: "2026-03-10T13:00:00.000Z",
    lastInboundAt: "2026-03-10T13:00:00.000Z",
    unreadCount: 0,
    windowClosesAt: null,
    lastMessage: null,
    ...overrides,
  };
}

/** A `POST /devices/:id/chats/messages` item. */
export function createMockMessage<T extends { id: string; chatId: string }>(
  overrides: T,
) {
  return {
    chatJid: "ana@lid",
    waMessageId: `WA-${overrides.id}`,
    senderName: "Ana Souza",
    fromMe: false,
    status: null,
    type: "text",
    content: { text: "Oi" },
    source: null,
    sentAt: "2026-03-10T13:00:00.000Z",
    deliveredAt: null,
    readAt: null,
    playedAt: null,
    failedAt: null,
    error: null,
    editedAt: null,
    deletedAt: null,
    reactions: [] as {
      emoji: string;
      fromMe: boolean;
      senderName: string | null;
      reactedAt: string;
    }[],
    ...overrides,
  };
}

/** The answer of `POST /devices/:id/chats/messages`. */
export function createMockMessagesPage(
  messages: unknown[],
  overrides: {
    nextBefore?: string | null;
    windowClosesAt?: string | null;
  } = {},
) {
  return {
    messages,
    nextBefore: null,
    windowClosesAt: null,
    serverTime: new Date().toISOString(),
    ...overrides,
  };
}

/** A message template, approved and with one variable. */
export function createMockTemplate<T extends { id: string; name: string }>(
  overrides: T,
) {
  return {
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
    variables: [
      { key: "body.1", component: "body", label: "1", example: "Ana" },
    ],
    updatedAt: "2026-02-01T12:00:00.000Z",
    ...overrides,
  };
}
