import { mockInstagramOutboxRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { GetInstagramMessageUseCase } from "./get-instagram-message.use-case";

describe("GetInstagramMessageUseCase", () => {
  const message = {
    id: "m-1",
    deviceId: "device-1",
    chatId: "chat-1",
    isReaction: false,
    requestHash: "h",
    status: "SERVER_ACK" as const,
    error: null,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:01.000Z"),
  };

  it("tells the state of a message of the account", async () => {
    const outbox = mockInstagramOutboxRepository();
    outbox.findById.mockResolvedValue(message);
    const out = await new GetInstagramMessageUseCase(outbox).execute(
      "account-1",
      "m-1",
    );
    expect(out).toEqual({
      messageId: "m-1",
      chatId: "chat-1",
      isReaction: false,
      status: "SERVER_ACK",
      error: null,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:01.000Z",
    });
    expect(outbox.findById).toHaveBeenCalledWith("account-1", "m-1");
  });

  it("a message of a device the token does not reach does not exist", async () => {
    const outbox = mockInstagramOutboxRepository();
    outbox.findById.mockResolvedValue(message);
    await expect(
      new GetInstagramMessageUseCase(outbox).execute(
        "account-1",
        "m-1",
        () => false,
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
    outbox.findById.mockResolvedValue(null);
    await expect(
      new GetInstagramMessageUseCase(outbox).execute("account-1", "m-1"),
    ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
  });
});
