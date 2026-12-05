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
    webhookDeliveries: (id: string) =>
      [...queryKeys.devices.all, "webhook-deliveries", id] as const,
    officialSetup: () => [...queryKeys.devices.all, "official-setup"] as const,
    instagramSetup: () =>
      [...queryKeys.devices.all, "instagram-setup"] as const,
    /** The imports of the history that are queued or running, of the account. */
    activeHistorySyncs: () =>
      [...queryKeys.devices.all, "history-syncs", "active"] as const,
  },
  instagram: {
    all: ["instagram"] as const,
    /** Every read of comments and mentions, whatever the ids. */
    allInteractions: () =>
      [...queryKeys.instagram.all, "interactions"] as const,
    /** The comments and mentions of the messages on screen. */
    interactions: (deviceId: string, ids: readonly string[]) =>
      [...queryKeys.instagram.allInteractions(), deviceId, ...ids] as const,
    /** The picture of a post, or of what a message shares. */
    preview: (deviceId: string, kind: "post" | "message", id: string) =>
      [...queryKeys.instagram.all, "preview", deviceId, kind, id] as const,
  },
  templates: {
    all: ["templates"] as const,
    /** The templates of a device and its newest import. */
    list: (deviceId: string) =>
      [...queryKeys.templates.all, "list", deviceId] as const,
    /** The templates of every official device, or of the WABA of one, with
     *  their sends and the newest import. */
    account: (deviceId: string | null) =>
      [...queryKeys.templates.all, "account", deviceId ?? "all"] as const,
  },
  contacts: {
    all: ["contacts"] as const,
    /** Every list, whatever its filter. */
    lists: () => [...queryKeys.contacts.all, "list"] as const,
    /** One list, a page at a time. The tags are sorted by the caller, so the
     *  same choice is the same list. */
    list: (filter: {
      search: string;
      tagIds: readonly string[];
      tagMatch: string;
      email: string;
      createdFrom: string | null;
      createdTo: string | null;
    }) =>
      [
        ...queryKeys.contacts.lists(),
        filter.search,
        filter.tagIds.join(","),
        filter.tagMatch,
        filter.email,
        filter.createdFrom ?? "",
        filter.createdTo ?? "",
      ] as const,
  },
  tags: {
    all: ["tags"] as const,
    /** Every tag of the account, with its count of contacts. */
    list: () => [...queryKeys.tags.all, "list"] as const,
  },
  account: {
    all: ["account"] as const,
    apiTokens: () => [...queryKeys.account.all, "api-tokens"] as const,
    apiHealth: () => [...queryKeys.account.all, "api-health"] as const,
  },
  messaging: {
    all: ["messaging"] as const,
    /** A send of any channel, polled until it settles. */
    sentMessage: (deviceId: string, messageId: string) =>
      [...queryKeys.messaging.all, "sent", deviceId, messageId] as const,
    /** The conversations an Instagram Sandbox can write to. */
    recipients: (deviceId: string) =>
      [...queryKeys.messaging.all, "recipients", deviceId] as const,
  },
  conversations: {
    all: ["conversations"] as const,
    /** Every list, whatever its filter. */
    allChats: () => [...queryKeys.conversations.all, "chats"] as const,
    /** One list of the inbox, a page at a time. The devices are sorted by the
     *  caller, so the same choice is the same list. */
    inbox: (filter: {
      tab: string;
      channel: string | null;
      deviceIds: readonly string[];
      search: string;
      /** The period, as instants; absent or null is open. */
      from?: string | null;
      to?: string | null;
    }) =>
      [
        ...queryKeys.conversations.allChats(),
        "inbox",
        filter.tab,
        filter.channel ?? "all",
        filter.deviceIds.join(","),
        filter.search,
        filter.from ?? "",
        filter.to ?? "",
      ] as const,
    /** Every chat read by its id. */
    chatsById: () => [...queryKeys.conversations.allChats(), "by-id"] as const,
    /** A chat read by its id: the one a link opens, when no list has it. */
    chat: (chatId: string) =>
      [...queryKeys.conversations.chatsById(), chatId] as const,
    /** The unread chats of the account: the dot on the menu. */
    summary: () => [...queryKeys.conversations.all, "summary"] as const,
    /** The messages of a conversation, a page at a time from the newest.
     *  Never polled: the live stream patches it. */
    messages: (chatId: string) =>
      [...queryKeys.conversations.all, "messages", chatId] as const,
  },
} as const;
