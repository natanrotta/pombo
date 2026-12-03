import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { makeChat } from "@modules/conversations/test/chat.factory";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockRepliesRepository } from "@modules/replies/test/mock-replies.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { ListWaitingChatsUseCase } from "./list-waiting-chats.use-case";

describe("ListWaitingChatsUseCase", () => {
  const now = new Date("2025-01-01T12:00:00Z");
  const since = new Date("2025-01-01T10:00:00Z");
  let devices: InMemoryDevicesRepository;
  let conversations: InMemoryConversationsRepository;
  let replies: ReturnType<typeof mockRepliesRepository>;
  let sut: ListWaitingChatsUseCase;
  let deviceId: string;

  const list = (canSend = true, accountId = "a") =>
    sut.execute(
      accountId,
      deviceId,
      { limit: 5 },
      { canSend, allowedRecipients: ["5511999990000"] },
    );

  beforeEach(() => {
    vi.useFakeTimers({ now });
    devices = new InMemoryDevicesRepository();
    conversations = new InMemoryConversationsRepository("a");
    replies = mockRepliesRepository();
    sut = new ListWaitingChatsUseCase(devices, replies, conversations);
    deviceId = devices.seed({ accountId: "a" }).id;
    devices.patch(deviceId, {
      waitingSince: since,
      waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 7 },
    });
  });
  afterEach(() => vi.useRealTimers());

  it("never reads another account's device", async () => {
    await expect(list(true, "b")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(replies.listWaiting).not.toHaveBeenCalled();
  });

  it("says when it is off, and looks at nothing", async () => {
    devices.patch(deviceId, { waitingSince: null });
    expect(await list()).toEqual({ enabled: false, chats: [], hasMore: false });
    expect(replies.listWaiting).not.toHaveBeenCalled();
  });

  it.each([
    [true, new Date("2025-01-01T12:10:00Z")],
    [false, null],
  ])("reserves only for who can answer (%s)", async (canSend, reserveUntil) => {
    await list(canSend);
    expect(replies.listWaiting).toHaveBeenCalledWith(deviceId, {
      type: "WHATSAPP",
      since,
      now,
      allowedRecipients: ["5511999990000"],
      limit: 5,
      messagesPerChat: 7,
      reserveUntil,
    });
  });

  it.each([true, false])(
    "asks to call again only if that returns other chats (%s)",
    async (canSend) => {
      replies.listWaiting.mockResolvedValue({ chats: [], hasMore: true });
      expect((await list(canSend)).hasMore).toBe(canSend);
    },
  );

  it("an official chat comes with its id, its window and what failed", async () => {
    deviceId = devices.seedOfficial({ accountId: "a", waitingSince: since }).id;
    const add = (props: {
      fromMe: boolean;
      status: "FAILED" | "READ" | null;
    }) => conversations.addMessage({ deviceId, chatJid: null, ...props }).id;
    const messageIds = [
      add({ fromMe: true, status: "READ" }),
      add({ fromMe: false, status: null }),
      add({ fromMe: true, status: "FAILED" }),
    ];
    // The window is already closed: it still waits.
    const windowClosesAt = new Date("2025-01-01T11:00:00Z");
    replies.listWaiting.mockResolvedValue({
      chats: [
        {
          chat: makeChat({
            id: "chat-1",
            type: "WHATSAPP_OFFICIAL",
            jid: null,
            deviceId,
            windowClosesAt,
          }),
          waitingSince: since,
          newMessages: 1,
          messageIds,
          newMessageIds: [messageIds[1]!],
        },
      ],
      hasMore: false,
    });

    const { chats } = await list();
    expect(replies.listWaiting).toHaveBeenCalledWith(
      deviceId,
      expect.objectContaining({ type: "WHATSAPP_OFFICIAL", since }),
    );
    expect(chats[0]).toMatchObject({
      id: "chat-1",
      jid: null,
      windowClosesAt: windowClosesAt.toISOString(),
    });
    expect(chats[0]!.messages.map(({ failed }) => failed)).toEqual([
      undefined,
      undefined,
      true,
    ]);
  });

  it("gives each chat its messages in order, with the new ones marked", async () => {
    const add = (
      props: Partial<Parameters<typeof conversations.addMessage>[0]>,
    ) => conversations.addMessage({ deviceId, chatJid: "team@g.us", ...props });
    const old = add({ fromMe: true, senderName: null, waMessageId: "WA-OLD" });
    const fresh = add({
      senderName: "Bia",
      content: { text: "e agora?", quotedWaMessageId: "WA-OLD" },
    });
    const outside = add({
      content: { text: "e isso?", quotedWaMessageId: "WA-NOT-HERE" },
    });
    replies.listWaiting.mockResolvedValue({
      chats: [
        {
          chat: makeChat({ jid: "team@g.us", name: "Equipe", deviceId }),
          waitingSince: since,
          newMessages: 2,
          messageIds: [old.id, fresh.id, "purged", outside.id],
          newMessageIds: [outside.id, fresh.id],
        },
      ],
      hasMore: true,
    });

    const { chats, ...rest } = await list();
    expect(rest).toEqual({ enabled: true, hasMore: true });
    expect(chats).toHaveLength(1);
    expect(chats[0]).toMatchObject({
      jid: "team@g.us",
      name: "Equipe",
      isGroup: true,
      waitingSince: since.toISOString(),
      newMessages: 2,
    });
    expect(chats[0]!.messages).toEqual([
      {
        id: old.id,
        senderName: null,
        fromMe: true,
        isNew: false,
        type: "text",
        content: { text: "oi" },
        sentAt: "2025-01-01T00:00:00.000Z",
      },
      expect.objectContaining({
        senderName: "Bia",
        isNew: true,
        content: { text: "e agora?" },
        replyTo: old.id,
      }),
      expect.not.objectContaining({ replyTo: expect.anything() as string }),
    ]);
  });
});
