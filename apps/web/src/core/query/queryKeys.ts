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
    officialSetup: () => [...queryKeys.devices.all, "official-setup"] as const,
  },
  official: {
    all: ["official"] as const,
    messageStatus: (id: string) =>
      [...queryKeys.official.all, "message-status", id] as const,
  },
  templates: {
    all: ["templates"] as const,
    /** The templates of a device and its newest import. */
    list: (deviceId: string) =>
      [...queryKeys.templates.all, "list", deviceId] as const,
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
    /** Every list, whatever its filter. */
    allChats: () => [...queryKeys.conversations.all, "chats"] as const,
    /** `deviceId` is empty for the list of every device. */
    chats: (deviceId: string, search: string) =>
      [...queryKeys.conversations.allChats(), deviceId, search] as const,
    /** The newest messages of a conversation, which are polled. */
    messages: (chatId: string) =>
      [...queryKeys.conversations.all, "messages", chatId] as const,
    /** What is older than the position `before`. Never polled, so it is not
     *  under `messages`. */
    olderMessages: (chatId: string, before: string | null) =>
      [
        ...queryKeys.conversations.all,
        "older-messages",
        chatId,
        before,
      ] as const,
  },
} as const;
