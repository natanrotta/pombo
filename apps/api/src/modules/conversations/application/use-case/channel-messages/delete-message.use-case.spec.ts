import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { DeleteMessageUseCase } from "./delete-message.use-case";

const NOW = new Date("2026-12-02T12:00:00.000Z");

describe("DeleteMessageUseCase", () => {
  let conversations: InMemoryConversationsRepository;
  let useCase: DeleteMessageUseCase;

  beforeEach(() => {
    const devices = new InMemoryDevicesRepository();
    devices.seed({ id: "qr-1", accountId: "account-1" });
    conversations = new InMemoryConversationsRepository();
    conversations.addChat({ deviceId: "qr-1", jid: "ana@lid" });
    conversations.addMessage({
      id: "msg-1",
      deviceId: "qr-1",
      chatJid: "ana@lid",
      hasMedia: true,
      content: { text: "segredo" },
    });
    useCase = new DeleteMessageUseCase(
      devices,
      conversations,
      new ChannelRegistry([]),
    );
  });

  it("deletes for me: the message keeps its place, without its content", async () => {
    await useCase.execute("account-1", "qr-1", "msg-1", "me", [], NOW);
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
    await useCase.execute("account-1", "qr-1", "msg-1", "me", [], NOW);
    await expect(
      useCase.execute("account-1", "qr-1", "msg-1", "me", [], NOW),
    ).resolves.toBeUndefined();
  });

  it("refuses to delete for everyone where the channel cannot", async () => {
    await expect(
      useCase.execute("account-1", "qr-1", "msg-1", "everyone"),
    ).rejects.toMatchObject({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED });
  });

  it.each([
    ["of another account", "account-2", "msg-1", ErrorCodes.DEVICE_NOT_FOUND],
    ["that does not exist", "account-1", "nope", ErrorCodes.MESSAGE_NOT_FOUND],
  ])("does not find a message %s", async (_, accountId, id, code) => {
    await expect(
      useCase.execute(accountId, "qr-1", id, "me"),
    ).rejects.toMatchObject({ code });
  });

  it("keeps a limited token to its own chats", async () => {
    await expect(
      useCase.execute("account-1", "qr-1", "msg-1", "me", ["5511999990000"]),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    await expect(
      useCase.execute("account-1", "qr-1", "msg-1", "me", ["ana@lid"], NOW),
    ).resolves.toBeUndefined();
  });
});
