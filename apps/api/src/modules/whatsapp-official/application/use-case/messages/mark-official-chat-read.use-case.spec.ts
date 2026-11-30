import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { MetaUnreachableError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { mockOfficialInboxRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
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
  const sut = new MarkOfficialChatReadUseCase(
    context.official,
    conversations,
    inbox,
    context.meta,
  );
  return { ...context, inbox, sut };
}

describe("MarkOfficialChatReadUseCase", () => {
  it("tells Meta once, and then marks everything until that message", async () => {
    const { sut, meta, inbox } = setup();
    inbox.markRead.mockImplementation(async () => {
      expect(meta.callsTo("markRead")).toHaveLength(1);
      return 3;
    });

    await expect(
      sut.execute("account-1", "device-1", "chat-1"),
    ).resolves.toEqual({ read: 3 });
    expect(meta.callsTo("markRead")).toEqual([
      ["meta-token", "200", "wamid.9"],
    ]);
    expect(inbox.findLastUnread).toHaveBeenCalledWith("device-1", "chat-1");
    expect(inbox.markRead).toHaveBeenCalledWith(
      "device-1",
      "chat-1",
      new Date("2025-01-01"),
      expect.any(Date),
    );
  });

  it("does nothing when everything is read", async () => {
    const { sut, meta, inbox } = setup();
    inbox.findLastUnread.mockResolvedValue(null);
    await expect(
      sut.execute("account-1", "device-1", "chat-1"),
    ).resolves.toEqual({ read: 0 });
    expect(meta.calls).toEqual([]);
    expect(inbox.markRead).not.toHaveBeenCalled();
  });

  it("marks nothing when Meta does not", async () => {
    const { sut, meta, inbox } = setup();
    const error = new MetaUnreachableError(true);
    meta.answer("markRead", error);
    await expect(sut.execute("account-1", "device-1", "chat-1")).rejects.toBe(
      error,
    );
    expect(inbox.markRead).not.toHaveBeenCalled();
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
