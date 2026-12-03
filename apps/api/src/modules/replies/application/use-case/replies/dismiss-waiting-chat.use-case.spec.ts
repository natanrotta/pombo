import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockRepliesRepository } from "@modules/replies/test/mock-replies.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { DismissWaitingChatUseCase } from "./dismiss-waiting-chat.use-case";

describe("DismissWaitingChatUseCase", () => {
  const since = new Date("2025-01-01");
  let devices: InMemoryDevicesRepository;
  let conversations: InMemoryConversationsRepository;
  let replies: ReturnType<typeof mockRepliesRepository>;
  let sut: DismissWaitingChatUseCase;
  let deviceId: string;
  let lastMessageId: string;
  let otherChatMessageId: string;

  const dismiss = ({
    accountId = "a",
    chatJid = "ana@lid",
    messageId = lastMessageId,
    allowed = [] as string[],
  } = {}) =>
    sut.execute(
      accountId,
      deviceId,
      { chatJid, lastMessageId: messageId },
      allowed,
    );

  beforeEach(() => {
    devices = new InMemoryDevicesRepository();
    conversations = new InMemoryConversationsRepository("a");
    replies = mockRepliesRepository();
    replies.dismiss.mockResolvedValue(2);
    sut = new DismissWaitingChatUseCase(devices, replies, conversations);
    deviceId = devices.seed({ accountId: "a" }).id;
    devices.patch(deviceId, { waitingSince: since });
    conversations.addChat({
      deviceId,
      jid: "ana@lid",
      phone: "5511999990000",
    });
    const add = (chatJid: string) =>
      conversations.addMessage({ deviceId, chatJid }).id;
    lastMessageId = add("ana@lid");
    otherChatMessageId = add("bia@lid");
  });

  it("takes off the list what the caller read", async () => {
    expect(await dismiss({ allowed: ["5511999990000"] })).toEqual({
      dismissed: 2,
    });
    expect(replies.dismiss).toHaveBeenCalledWith(
      deviceId,
      chatIdOf("ana@lid"),
      lastMessageId,
      { type: "WHATSAPP", since, now: expect.any(Date) as Date },
    );
  });

  it.each([
    ["another account", { accountId: "b" }, ErrorCodes.DEVICE_NOT_FOUND],
    ["an unknown chat", { chatJid: "x@lid" }, ErrorCodes.CHAT_NOT_FOUND],
    [
      "other recipients",
      { allowed: ["551"] },
      ErrorCodes.RECIPIENT_NOT_ALLOWED,
    ],
    ["an unknown message", { messageId: "x" }, ErrorCodes.MESSAGE_NOT_FOUND],
  ])("refuses %s", async (_case, input, code) => {
    await expect(dismiss(input)).rejects.toMatchObject({ code });
    expect(replies.dismiss).not.toHaveBeenCalled();
  });

  it("refuses a message of another chat", async () => {
    await expect(
      dismiss({ messageId: otherChatMessageId }),
    ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
  });

  describe("in an official device", () => {
    beforeEach(() => {
      deviceId = devices.seedOfficial({
        accountId: "a",
        waitingSince: since,
      }).id;
      conversations.addChat({
        id: "chat-1",
        type: "WHATSAPP_OFFICIAL",
        deviceId,
        jid: null,
        phone: "5511999990000",
      });
      const add = (chatId: string) =>
        conversations.addMessage({ deviceId, chatJid: null, chatId }).id;
      lastMessageId = add("chat-1");
      otherChatMessageId = add("chat-2");
    });

    it.each([[["chat-1"]], [["5511999990000"]]])(
      "takes the chat's id, for a token limited to %j",
      async (allowed) => {
        await dismiss({ chatJid: "chat-1", allowed });
        expect(replies.dismiss).toHaveBeenCalledWith(
          deviceId,
          "chat-1",
          lastMessageId,
          {
            type: "WHATSAPP_OFFICIAL",
            since,
            now: expect.any(Date) as Date,
          },
        );
      },
    );

    it("refuses other recipients, and a message of another chat", async () => {
      await expect(
        dismiss({ chatJid: "chat-1", allowed: ["chat-2"] }),
      ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
      // Neither of them has a jid.
      await expect(
        dismiss({ chatJid: "chat-1", messageId: otherChatMessageId }),
      ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
      expect(replies.dismiss).not.toHaveBeenCalled();
    });
  });

  it("does nothing while it is off", async () => {
    devices.patch(deviceId, { waitingSince: null });
    expect(await dismiss()).toEqual({ dismissed: 0 });
    expect(replies.dismiss).not.toHaveBeenCalled();
  });
});
