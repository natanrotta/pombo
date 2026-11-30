import { mockOfficialOutboxRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeOfficialMessage } from "@modules/whatsapp-official/test/official.factory";
import { ErrorCodes } from "@shared/error/error-codes";
import { GetOfficialMessageUseCase } from "./get-official-message.use-case";

describe("GetOfficialMessageUseCase", () => {
  const error = {
    code: 131026,
    reason: "recipient_unavailable",
    details: "Undeliverable",
    action: null,
  } as const;
  const message = makeOfficialMessage({ status: "FAILED", error });

  function setup() {
    const outbox = mockOfficialOutboxRepository();
    outbox.findById.mockResolvedValue(message);
    return { outbox, sut: new GetOfficialMessageUseCase(outbox) };
  }

  it("says how it is, and never who sent the request", async () => {
    const { sut, outbox } = setup();
    await expect(sut.execute("account-1", message.id)).resolves.toEqual({
      messageId: message.id,
      chatId: "chat-1",
      status: "FAILED",
      error,
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2025-01-01T00:00:00.000Z",
    });
    expect(outbox.findById).toHaveBeenCalledWith("account-1", message.id);
  });

  it("hides another account's one, and one that does not exist", async () => {
    const { sut, outbox } = setup();
    outbox.findById.mockResolvedValue(null);
    await expect(sut.execute("account-2", message.id)).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.MESSAGE_NOT_FOUND,
    });
  });

  it("hides the one of a device that the token does not reach", async () => {
    const { sut } = setup();
    const canUse = vi.fn().mockReturnValue(false);
    await expect(
      sut.execute("account-1", message.id, canUse),
    ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
    expect(canUse).toHaveBeenCalledWith("device-1");

    await expect(
      sut.execute("account-1", message.id, () => true),
    ).resolves.toMatchObject({ messageId: message.id });
  });
});
