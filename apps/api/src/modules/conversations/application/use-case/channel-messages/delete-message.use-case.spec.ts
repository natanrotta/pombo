import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type {
  ChannelDeleteInput,
  IChannel,
} from "@modules/conversations/domain/provider/channel.interface";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  DeleteMessageUseCase,
  type DeleteMessageInput,
} from "./delete-message.use-case";

const NOW = new Date("2026-12-02T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;

describe("DeleteMessageUseCase", () => {
  let conversations: InMemoryConversationsRepository;
  let deleted: ChannelDeleteInput[];
  let useCase: DeleteMessageUseCase;

  const input = (
    overrides: Partial<DeleteMessageInput> = {},
  ): DeleteMessageInput => ({
    accountId: "account-1",
    deviceId: "qr-1",
    messageId: "msg-1",
    scope: "me",
    recipientRule: "anyone",
    source: "api",
    idempotencyKey: "key-1",
    ...overrides,
  });

  beforeEach(() => {
    const devices = new InMemoryDevicesRepository();
    devices.seed({ id: "qr-1", accountId: "account-1" });
    devices.seedOfficial({ id: "official-1", accountId: "account-1" });
    conversations = new InMemoryConversationsRepository();
    conversations.addChat({ deviceId: "qr-1", jid: "ana@lid" });
    conversations.addMessage({
      id: "msg-1",
      deviceId: "qr-1",
      chatJid: "ana@lid",
      hasMedia: true,
      content: { text: "segredo" },
    });
    conversations.addMessage({
      id: "ours-1",
      deviceId: "qr-1",
      chatJid: "ana@lid",
      fromMe: true,
      sentAt: new Date(NOW.getTime() - HOUR),
    });
    deleted = [];
    const whatsapp = {
      type: "WHATSAPP",
      deleteForEveryone: (request: ChannelDeleteInput) => {
        deleted.push(request);
        return Promise.resolve({ messageId: "out-1", status: "PENDING" });
      },
    } as unknown as IChannel;
    useCase = new DeleteMessageUseCase(
      devices,
      conversations,
      new ChannelRegistry([whatsapp]),
    );
  });

  it("deletes for me: the message keeps its place, without its content", async () => {
    await expect(useCase.execute(input(), NOW)).resolves.toBeNull();
    const message = await conversations.findMessage(
      "account-1",
      "qr-1",
      "msg-1",
    );
    expect(message?.hasMedia).toBe(false);
    expect(message?.toJSON()).toMatchObject({
      type: "system",
      content: {},
      media: null,
      deletedAt: NOW.toISOString(),
      deletedScope: "ME",
    });
  });

  it("deletes twice without an error", async () => {
    await useCase.execute(input(), NOW);
    await expect(useCase.execute(input(), NOW)).resolves.toBeNull();
  });

  it("queues a delete for everyone of one of ours, under the caller's key", async () => {
    const sent = await useCase.execute(
      input({ messageId: "ours-1", scope: "everyone" }),
      NOW,
    );
    expect(sent).toEqual({ messageId: "out-1", status: "PENDING" });
    expect(deleted).toEqual([
      {
        accountId: "account-1",
        deviceId: "qr-1",
        to: "ana@lid",
        messageId: "ours-1",
        idempotencyKey: "key-1",
        source: "api",
        allowedRecipients: [],
      },
    ]);
    // Nothing changes here until WhatsApp took it.
    const message = await conversations.findMessage(
      "account-1",
      "qr-1",
      "ours-1",
    );
    expect(message?.toJSON().deletedAt).toBeNull();
  });

  it.each([
    ["the person's message", "msg-1", NOW],
    [
      "one of ours that is too old",
      "ours-1",
      new Date(NOW.getTime() + 60 * HOUR),
    ],
  ])("refuses to delete for everyone %s", async (_, messageId, now) => {
    await expect(
      useCase.execute(input({ messageId, scope: "everyone" }), now),
    ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_DELETABLE });
    expect(deleted).toEqual([]);
  });

  it("refuses to delete for everyone where the channel cannot", async () => {
    await expect(
      useCase.execute(input({ deviceId: "official-1", scope: "everyone" })),
    ).rejects.toMatchObject({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED });
  });

  it.each([
    ["of another account", "account-2", "msg-1", ErrorCodes.DEVICE_NOT_FOUND],
    ["that does not exist", "account-1", "nope", ErrorCodes.MESSAGE_NOT_FOUND],
  ])("does not find a message %s", async (_, accountId, messageId, code) => {
    await expect(
      useCase.execute(input({ accountId, messageId })),
    ).rejects.toMatchObject({ code });
  });

  it("keeps a limited token to its own chats", async () => {
    await expect(
      useCase.execute(input({ allowedRecipients: ["5511999990000"] })),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    await expect(
      useCase.execute(
        input({
          messageId: "ours-1",
          scope: "everyone",
          allowedRecipients: ["5511999990000"],
        }),
        NOW,
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    await expect(
      useCase.execute(input({ allowedRecipients: ["ana@lid"] }), NOW),
    ).resolves.toBeNull();
  });

  describe("a token that acts only where the person already wrote", () => {
    beforeEach(() => {
      // The number wrote first; the person never answered.
      conversations.addChat({
        deviceId: "qr-1",
        jid: "caio@lid",
        lastInboundAt: null,
      });
      conversations.addMessage({
        id: "ours-2",
        deviceId: "qr-1",
        chatJid: "caio@lid",
        fromMe: true,
        sentAt: new Date(NOW.getTime() - HOUR),
      });
    });

    it("does not delete for everyone in a chat where the person never wrote", async () => {
      await expect(
        useCase.execute(
          input({
            messageId: "ours-2",
            scope: "everyone",
            recipientRule: "known",
          }),
          NOW,
        ),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: ErrorCodes.RECIPIENT_NOT_KNOWN,
      });
      expect(deleted).toEqual([]);
    });

    it("deletes for everyone where the person wrote, and for me anywhere", async () => {
      await useCase.execute(
        input({
          messageId: "ours-1",
          scope: "everyone",
          recipientRule: "known",
        }),
        NOW,
      );
      expect(deleted).toHaveLength(1);
      // Only Pingo sees a delete for me: nobody is contacted.
      await expect(
        useCase.execute(
          input({ messageId: "ours-2", recipientRule: "known" }),
          NOW,
        ),
      ).resolves.toBeNull();
    });
  });
});
