import type {
  DownloadMediaUseCase,
  MarkChatReadUseCase,
} from "@modules/conversations/application/use-case/conversations";
import type { ChannelSendInput } from "@modules/conversations/domain/provider/channel.interface";
import type { GetMessageStatusUseCase } from "@modules/messaging/application/use-case/messages/get-message-status.use-case";
import type { SendMessageUseCase } from "@modules/messaging/application/use-case/messages/send-message.use-case";
import type { StartWhatsAppChatUseCase } from "@modules/messaging/application/use-case/messages/start-whatsapp-chat.use-case";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { makeOutboxMessage } from "@modules/messaging/test/outbox-message.factory";
import { ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { WhatsAppChannel } from "./whatsapp-channel.service";

describe("WhatsAppChannel", () => {
  const sendMessage = { execute: vi.fn(), resend: vi.fn() };
  const messageStatus = { find: vi.fn() };
  const gateway = new FakeWhatsAppGateway();
  const startChat = { execute: vi.fn() };
  const channel = new WhatsAppChannel(
    sendMessage as unknown as SendMessageUseCase,
    { execute: vi.fn() } as unknown as MarkChatReadUseCase,
    { execute: vi.fn() } as unknown as DownloadMediaUseCase,
    messageStatus as unknown as GetMessageStatusUseCase,
    gateway,
    startChat as unknown as StartWhatsAppChatUseCase,
  );

  const input = (
    overrides: Partial<ChannelSendInput> = {},
  ): ChannelSendInput => ({
    accountId: "a",
    deviceId: "d",
    to: "ana@lid",
    message: { type: "text", text: "oi" },
    idempotencyKey: "12345678",
    source: "api",
    allowedRecipients: [],
    allowMediaUrls: false,
    ...overrides,
  });

  beforeEach(() => vi.clearAllMocks());

  it("starts a chat by number through its use case", async () => {
    startChat.execute.mockResolvedValue({ chatId: "c1" });
    const request = { accountId: "a", deviceId: "d", phone: "5511988887777" };
    await expect(channel.startChat(request)).resolves.toEqual({
      chatId: "c1",
    });
    expect(startChat.execute).toHaveBeenCalledWith(request);
  });

  it("takes only digits for a phone, anything else for a chat", async () => {
    await channel.send(input({ to: "5511999990000" }));
    await channel.send(input());
    expect(
      sendMessage.execute.mock.calls.map(([call]) => call.recipient),
    ).toEqual([{ phone: "5511999990000" }, { chatJid: "ana@lid" }]);
  });

  it("keeps who sent it, for the outbox's audit", async () => {
    await channel.send(input({ userId: "u-1" }));
    await channel.send(input());
    expect(sendMessage.execute.mock.calls.map(([call]) => call.userId)).toEqual(
      ["u-1", undefined],
    );
  });

  it("sends an upload as its link, naming the upload and its file", async () => {
    await channel.send(
      input({
        message: {
          type: "document",
          media: {
            upload: {
              id: "u-1",
              key: "media/account-1/device-1/copy-1",
              link: "https://s3.test/u-1?sig",
              mimeType: "application/pdf",
              sizeBytes: 10,
              fileName: "a.pdf",
            },
          },
        },
        replyToMessageId: "q-1",
      }),
    );
    expect(sendMessage.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        message: {
          type: "document",
          media: "https://s3.test/u-1?sig",
          uploadId: "u-1",
          // The copy of the upload that the message keeps.
          file: {
            key: "media/account-1/device-1/copy-1",
            mimeType: "application/pdf",
            sizeBytes: 10,
          },
          caption: undefined,
          fileName: "a.pdf",
          quotedMessageId: "q-1",
        },
      }),
    );
  });

  it("shares a place and contact cards, quoting what it answers", async () => {
    const location = { latitude: -23.5, longitude: -46.6 };
    const contacts = [{ name: "Ana", phones: ["5511999990000"] }];
    await channel.send(
      input({ message: { type: "location", location }, replyToMessageId: "q" }),
    );
    await channel.send(input({ message: { type: "contacts", contacts } }));
    expect(
      sendMessage.execute.mock.calls.map(([call]) => call.message),
    ).toEqual([
      { type: "location", location, quotedMessageId: "q" },
      { type: "contacts", contacts, quotedMessageId: undefined },
    ]);
  });

  it("queues a delete for everyone as a revoke, with no file allowed", async () => {
    sendMessage.execute.mockResolvedValue({
      messageId: "s-1",
      status: "PENDING",
    });
    await expect(
      channel.deleteForEveryone({
        accountId: "a",
        deviceId: "d",
        to: "ana@lid",
        messageId: "m-1",
        idempotencyKey: "delete-for-everyone:m-1",
        source: "dashboard",
        allowedRecipients: [],
      }),
    ).resolves.toEqual({ messageId: "s-1", status: "PENDING" });
    expect(sendMessage.execute).toHaveBeenCalledWith({
      accountId: "a",
      deviceId: "d",
      recipient: { chatJid: "ana@lid" },
      message: { type: "revoke", targetMessageId: "m-1" },
      idempotencyKey: "delete-for-everyone:m-1",
      source: "dashboard",
      allowedRecipients: [],
      allowMediaUrls: false,
    });
  });

  it("says where a send is: its message is in the chat from the send on", async () => {
    const sent = makeOutboxMessage({ id: "out-1", chatId: "c-1" });
    messageStatus.find.mockResolvedValue(sent);
    await expect(channel.findSent("a", "d", "out-1")).resolves.toEqual({
      messageId: "out-1",
      storedMessageId: "out-1",
      chatId: "c-1",
      status: "PENDING",
      failureReason: null,
      error: null,
      createdAt: sent.toJSON().createdAt,
      updatedAt: sent.toJSON().updatedAt,
    });
    expect(messageStatus.find).toHaveBeenCalledWith("a", "out-1", ["d"]);
  });

  it.each(["reaction", "revoke"] as const)(
    "has no stored message for a %s, whose row only carries the send",
    async (type) => {
      messageStatus.find.mockResolvedValue(
        makeOutboxMessage({ id: "out-1", chatId: "c-1", type }),
      );
      await expect(channel.findSent("a", "d", "out-1")).resolves.toMatchObject({
        messageId: "out-1",
        storedMessageId: null,
        chatId: "c-1",
      });
    },
  );

  it("sends a message that failed again through the send use case", async () => {
    sendMessage.resend.mockResolvedValue({
      messageId: "s-2",
      status: "PENDING",
    });
    const request = {
      accountId: "a",
      deviceId: "d",
      messageId: "m-1",
      idempotencyKey: "again-1",
      source: "dashboard" as const,
      allowedRecipients: [],
    };
    await expect(channel.resend(request)).resolves.toEqual({
      messageId: "s-2",
      status: "PENDING",
    });
    expect(sendMessage.resend).toHaveBeenCalledWith(request);
  });

  describe("the photo of a chat", () => {
    const target = {
      accountId: "a",
      deviceId: "d",
      chatId: "c",
      isGroup: false,
      jid: "ana@lid",
      phone: null,
      igsid: null,
      username: null,
    };

    it("asks the connector by the chat's JID", async () => {
      gateway.avatars.set("ana@lid", {
        data: Buffer.from("jpeg"),
        mimeType: "image/jpeg",
        fileName: null,
      });
      const photo = await channel.fetchAvatar(target);
      expect(gateway.calls).toContain("fetchAvatar:d:ana@lid");
      expect(photo?.mimeType).toBe("image/jpeg");
      const chunks: Buffer[] = [];
      for await (const chunk of photo!.body) chunks.push(chunk as Buffer);
      expect(Buffer.concat(chunks).toString()).toBe("jpeg");
    });

    it("has none when the person has none, or the chat has no JID", async () => {
      expect(await channel.fetchAvatar({ ...target, jid: "bia@lid" })).toBe(
        null,
      );
      expect(await channel.fetchAvatar({ ...target, jid: null })).toBe(null);
    });
  });

  describe("the read receipts", () => {
    const target = {
      accountId: "a",
      deviceId: "d",
      chatId: "c",
      jid: "1@g.us",
      igsid: null,
      windowClosesAt: null,
      messages: [
        { waMessageId: "A", senderJid: "9@lid" },
        { waMessageId: "B", senderJid: "8@lid" },
      ],
    };

    beforeEach(() => {
      gateway.calls.length = 0;
      gateway.failure = null;
      gateway.enabled = true;
    });

    it("sends them through the connector", async () => {
      await channel.sendReadReceipt(target);
      expect(gateway.calls).toEqual(["sendReadReceipts:d:1@g.us:A,B"]);
    });

    it("skips them while the session is offline, or without a connector", async () => {
      gateway.failure = new ServiceUnavailableError(
        "offline",
        undefined,
        ErrorCodes.DEVICE_OFFLINE,
      );
      await expect(channel.sendReadReceipt(target)).resolves.toBeUndefined();
      gateway.failure = null;
      gateway.enabled = false;
      gateway.calls.length = 0;
      await channel.sendReadReceipt(target);
      expect(gateway.calls).toEqual([]);
    });

    it("lets any other error reach the queue, which tries again", async () => {
      const error = new Error("socket closed");
      gateway.failure = error;
      await expect(channel.sendReadReceipt(target)).rejects.toBe(error);
      gateway.failure = null;
    });
  });
});
