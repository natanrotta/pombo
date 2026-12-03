import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { CHAT, DEVICE } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { SendInstagramReadReceiptUseCase } from "./send-instagram-read-receipt.use-case";

const target = (overrides: Record<string, unknown> = {}) => ({
  accountId: "account-1",
  deviceId: DEVICE,
  chatId: CHAT,
  jid: null,
  igsid: "998877",
  windowClosesAt: new Date(Date.now() + 60 * 60_000),
  messages: [{ waMessageId: "mid.1", senderJid: null }],
  ...overrides,
});

function setup() {
  const context = makeInstagramContext();
  const sut = new SendInstagramReadReceiptUseCase(
    context.accounts,
    context.instagram,
    context.graph,
    context.logger,
  );
  return { ...context, sut };
}

describe("SendInstagramReadReceiptUseCase", () => {
  it("tells the person inside the window", async () => {
    const { sut, graph, accounts } = setup();
    await sut.execute(target());
    expect(accounts.findCredentialsInternal).toHaveBeenCalledWith(DEVICE);
    expect(graph.markSeen).toHaveBeenCalledWith(expect.anything(), "998877");
  });

  it("says nothing outside the window, or to someone who never wrote", async () => {
    const { sut, graph } = setup();
    await sut.execute(target({ windowClosesAt: new Date(Date.now() - 1000) }));
    await sut.execute(target({ igsid: null }));
    expect(graph.markSeen).not.toHaveBeenCalled();
  });

  it("logs a refusal, which asking again would not change", async () => {
    const { sut, graph, logger } = setup();
    graph.markSeen.mockRejectedValue(new InstagramApiError(10, 2534022, null));
    await expect(sut.execute(target())).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
  });

  it("raises when Instagram does not answer, so the queue tries again", async () => {
    const { sut, graph } = setup();
    const error = new InstagramUnreachableError(false);
    graph.markSeen.mockRejectedValue(error);
    await expect(sut.execute(target())).rejects.toBe(error);
  });
});
