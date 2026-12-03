import { CHAT_READ_RECEIPT_QUEUE } from "@modules/conversations/domain/value-object/read-receipt-queue";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { MetaUnreachableError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { mockOfficialInboxRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider, mockQueueProvider } from "@test/mocks";
import { MarkOfficialChatReadUseCase } from "./mark-official-chat-read.use-case";

const PHONE = "5511988887777";

function setup() {
  const context = makeOfficialContext();
  const conversations = new InMemoryConversationsRepository();
  const inbox = mockOfficialInboxRepository();
  conversations.addChat({
    id: "chat-1",
    deviceId: "device-1",
    jid: null,
    phone: PHONE,
  });
  inbox.findLastUnread.mockResolvedValue({
    waMessageId: "wamid.9",
    occurredAt: new Date("2025-01-01"),
  });
  inbox.markRead.mockResolvedValue(3);
  const queues = mockQueueProvider();
  const logger = mockLoggerProvider();
  const sut = new MarkOfficialChatReadUseCase(
    context.official,
    conversations,
    inbox,
    queues,
    logger,
  );
  return { ...context, inbox, queues, logger, sut };
}

describe("MarkOfficialChatReadUseCase", () => {
  it("marks everything until the newest unread in Pingo, then queues Meta's receipt", async () => {
    const { sut, meta, inbox, queues } = setup();

    await expect(
      sut.execute("account-1", "device-1", "chat-1"),
    ).resolves.toEqual({ read: 3 });
    expect(inbox.findLastUnread).toHaveBeenCalledWith("device-1", "chat-1");
    expect(inbox.markRead).toHaveBeenCalledWith(
      "device-1",
      "chat-1",
      new Date("2025-01-01"),
      expect.any(Date),
    );
    const readAt = (inbox.markRead.mock.calls[0]![3] as Date).toISOString();
    expect(queues.announce).toHaveBeenCalledWith(CHAT_READ_RECEIPT_QUEUE, {
      chatId: "chat-1",
      readAt,
    });
    // Meta is never called in the request: only the queue does it.
    expect(meta.calls).toEqual([]);
  });

  it("queue down keeps the read and answers OK", async () => {
    const { sut, inbox, queues, logger } = setup();
    queues.announce.mockRejectedValue(new Error("Redis is down"));

    await expect(
      sut.execute("account-1", "device-1", "chat-1"),
    ).resolves.toMatchObject({
      read: expect.any(Number),
    });
    expect(inbox.markRead).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: "chat-1", error: "Redis is down" }),
      expect.any(String),
    );
  });

  it("does nothing when everything is read", async () => {
    const { sut, meta, inbox, queues } = setup();
    inbox.findLastUnread.mockResolvedValue(null);
    await expect(
      sut.execute("account-1", "device-1", "chat-1"),
    ).resolves.toEqual({ read: 0 });
    expect(meta.calls).toEqual([]);
    expect(inbox.markRead).not.toHaveBeenCalled();
    expect(queues.announce).not.toHaveBeenCalled();
  });

  it("reads in Pingo even when Meta is unreachable or the token is gone", async () => {
    const { sut, meta, inbox, accounts } = setup();
    meta.answer("markRead", new MetaUnreachableError(true));
    accounts.findCredentials.mockResolvedValue({
      ...(await accounts.findCredentials("account-1", "device-1"))!,
      token: null,
    });
    await expect(
      sut.execute("account-1", "device-1", "chat-1"),
    ).resolves.toEqual({ read: 3 });
    expect(inbox.markRead).toHaveBeenCalled();
  });

  it.each([
    ["anyone", [], true],
    ["its id", ["chat-1"], true],
    ["its phone", [PHONE], true],
    ["somebody else", ["chat-2"], false],
  ])("a token that reaches %s", async (_name, allowed, isOk) => {
    const { sut, meta } = setup();
    const marked = sut.execute("account-1", "device-1", "chat-1", allowed);
    if (isOk) {
      await expect(marked).resolves.toEqual({ read: 3 });
      return;
    }
    await expect(marked).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCodes.RECIPIENT_NOT_ALLOWED,
    });
    expect(meta.calls).toEqual([]);
  });

  it("does not see another account's device", async () => {
    const { sut, accounts } = setup();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(
      sut.execute("account-2", "device-1", "chat-1"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });

  it("does not see the chat of another device", async () => {
    const { sut, inbox } = setup();
    await expect(
      sut.execute("account-1", "device-2", "chat-1"),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.CHAT_NOT_FOUND,
    });
    expect(inbox.findLastUnread).not.toHaveBeenCalled();
  });
});
