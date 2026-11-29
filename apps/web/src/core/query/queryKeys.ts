export const queryKeys = {
  devices: {
    all: ["devices"] as const,
    list: () => [...queryKeys.devices.all, "list"] as const,
    detail: (id: string) => [...queryKeys.devices.all, "detail", id] as const,
    /** Each try to connect has its own: it must not see the answers of another. */
    qr: (id: string, attempt?: number) =>
      attempt === undefined
        ? ([...queryKeys.devices.all, "qr", id] as const)
        : ([...queryKeys.devices.all, "qr", id, attempt] as const),
    groups: (id: string) => [...queryKeys.devices.all, "groups", id] as const,
    connectionLog: (id: string) =>
      [...queryKeys.devices.all, "connection-log", id] as const,
    webhookDeliveries: (id: string) =>
      [...queryKeys.devices.all, "webhook-deliveries", id] as const,
  },
  account: {
    all: ["account"] as const,
    apiTokens: () => [...queryKeys.account.all, "api-tokens"] as const,
  },
  messaging: {
    all: ["messaging"] as const,
    messageStatus: (id: string) =>
      [...queryKeys.messaging.all, "message-status", id] as const,
    queueSummary: () => [...queryKeys.messaging.all, "queue-summary"] as const,
    review: () => [...queryKeys.messaging.all, "review"] as const,
  },
  conversations: {
    all: ["conversations"] as const,
    /** Every search of a device's conversations. */
    deviceChats: (deviceId: string) =>
      [...queryKeys.conversations.all, "chats", deviceId] as const,
    chats: (deviceId: string, search: string) =>
      [...queryKeys.conversations.deviceChats(deviceId), search] as const,
    messages: (deviceId: string, chatJid: string) =>
      [...queryKeys.conversations.all, "messages", deviceId, chatJid] as const,
  },
} as const;
