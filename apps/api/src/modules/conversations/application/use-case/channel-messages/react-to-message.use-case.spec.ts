import { ErrorCodes } from "@shared/error/error-codes";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { ReactToMessageUseCase } from "./react-to-message.use-case";
import type { SendChannelMessageUseCase } from "./send-channel-message.use-case";

describe("ReactToMessageUseCase", () => {
  let conversations: InMemoryConversationsRepository;
  let send: { execute: ReturnType<typeof vi.fn> };
  let useCase: ReactToMessageUseCase;

  const input = {
    accountId: "account-1",
    deviceId: "qr-1",
    messageId: "msg-1",
    emoji: "👍",
    idempotencyKey: "12345678",
    source: "api" as const,
    allowedRecipients: ["ana@lid"],
    recipientRule: "known" as const,
  };

  beforeEach(() => {
    conversations = new InMemoryConversationsRepository();
    conversations.addMessage({
      id: "msg-1",
      deviceId: "qr-1",
      chatJid: "ana@lid",
    });
    send = {
      execute: vi.fn().mockResolvedValue({ messageId: "r", status: "PENDING" }),
    };
    useCase = new ReactToMessageUseCase(
      conversations,
      send as unknown as SendChannelMessageUseCase,
    );
  });

  it("reacts in the message's own chat", async () => {
    await expect(useCase.execute(input)).resolves.toEqual({
      messageId: "r",
      status: "PENDING",
    });
    const [sent] = send.execute.mock.calls[0]!;
    expect(sent).toMatchObject({
      accountId: "account-1",
      deviceId: "qr-1",
      message: { type: "reaction", emoji: "👍", targetMessageId: "msg-1" },
      allowedRecipients: ["ana@lid"],
      // The send checks the token's rule on the chat.
      recipientRule: "known",
      allowMediaUrls: false,
    });
    expect(sent.to).toEqual({ chatId: expect.any(String) });
  });

  it.each([
    ["of another device", { deviceId: "qr-2" }],
    ["of another account", { accountId: "account-2" }],
    ["that does not exist", { messageId: "nope" }],
  ])("does not find a message %s", async (_, overrides) => {
    await expect(
      useCase.execute({ ...input, ...overrides }),
    ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
    expect(send.execute).not.toHaveBeenCalled();
  });
});
