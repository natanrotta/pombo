import { GetMessageStatusUseCase } from "./get-message-status.use-case";
import { InMemoryOutboxRepository } from "@modules/messaging/test/in-memory-outbox.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("GetMessageStatusUseCase", () => {
  const outbox = new InMemoryOutboxRepository();
  outbox.accountOf.set("d1", "a");
  const message = outbox.seed({ deviceId: "d1", status: "READ" });
  const sut = new GetMessageStatusUseCase(outbox);

  it("returns the status", async () => {
    expect(await sut.execute("a", message.id)).toMatchObject({
      messageId: message.id,
      status: "READ",
    });
    expect(await sut.execute("a", message.id, ["d1"])).toBeDefined();
  });

  it("finds the send itself, with its chat, under the same rules", async () => {
    const found = await sut.find("a", message.id, ["d1"]);
    expect(found.id).toBe(message.id);
    expect(found.chatId).toBe(message.chatId);
    await expect(sut.find("b", message.id)).rejects.toMatchObject({
      code: ErrorCodes.MESSAGE_NOT_FOUND,
    });
    await expect(sut.find("a", message.id, ["d2"])).rejects.toMatchObject({
      code: ErrorCodes.MESSAGE_NOT_FOUND,
    });
  });

  it.each<[string, string, string, string[]]>([
    ["of another account", "b", message.id, []],
    ["that does not exist", "a", "nope", []],
    ["of a device the token does not reach", "a", message.id, ["d2"]],
  ])("hides a message %s", async (_what, account, id, deviceIds) => {
    await expect(sut.execute(account, id, deviceIds)).rejects.toMatchObject({
      code: ErrorCodes.MESSAGE_NOT_FOUND,
    });
  });
});
