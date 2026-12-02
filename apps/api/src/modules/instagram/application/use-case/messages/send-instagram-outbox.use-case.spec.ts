import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import type { ClaimedInstagramMessage } from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import { CHAT, DEVICE } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { mockInstagramOutboxRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { mockStorageProvider } from "@test/mocks";
import { SendInstagramOutboxUseCase } from "./send-instagram-outbox.use-case";

const claimed = (
  over: Partial<ClaimedInstagramMessage> = {},
): ClaimedInstagramMessage => ({
  id: "message-1",
  deviceId: DEVICE,
  chatId: CHAT,
  outgoing: { text: "oi" },
  attempts: 1,
  expiresAt: new Date(Date.now() + 3600_000),
  windowClosesAt: new Date(Date.now() + 3600_000),
  to: "998877",
  ...over,
});

function setup(message = claimed()) {
  const context = makeInstagramContext();
  const outbox = mockInstagramOutboxRepository();
  outbox.claimNext.mockResolvedValueOnce(message).mockResolvedValue(null);
  const storage = mockStorageProvider();
  storage.getSignedUrl.mockResolvedValue("https://bucket/signed");
  const sut = new SendInstagramOutboxUseCase(
    outbox,
    context.accounts,
    context.graph,
    context.instagram,
    storage,
  );
  return { ...context, outbox, storage, sut };
}

describe("SendInstagramOutboxUseCase", () => {
  it("sends to the person, quoting what it answers, and saves Meta's id", async () => {
    const { sut, outbox, graph } = setup(
      claimed({ outgoing: { text: "oi", replyToMid: "m-9" } }),
    );
    await sut.execute(CHAT);
    expect(graph.send).toHaveBeenCalledWith(
      expect.objectContaining({ instagramId: "17841473733036743" }),
      "998877",
      { text: "oi" },
      "m-9",
    );
    expect(outbox.complete).toHaveBeenCalledWith(
      expect.objectContaining({ id: "message-1" }),
      "mid-1",
    );
  });

  it("an upload leaves as a link that lasts an hour", async () => {
    const { sut, graph, storage } = setup(
      claimed({
        outgoing: { image: { storageKey: "instagram/device-1/a.jpg" } },
      }),
    );
    await sut.execute(CHAT);
    expect(storage.getSignedUrl).toHaveBeenCalledWith(
      "instagram/device-1/a.jpg",
      3600,
    );
    expect(graph.send).toHaveBeenCalledWith(
      expect.anything(),
      "998877",
      { imageUrl: "https://bucket/signed" },
      null,
    );
  });

  it("fails what can no longer go, without asking Meta", async () => {
    const closed = setup(
      claimed({ windowClosesAt: new Date(Date.now() - 1000) }),
    );
    await closed.sut.execute(CHAT);
    expect(closed.graph.send).not.toHaveBeenCalled();
    expect(closed.outbox.fail).toHaveBeenCalledWith(
      expect.anything(),
      { code: null, reason: "reply_window_closed", details: null },
      expect.any(Date),
    );
    const unreadable = setup(claimed({ outgoing: null }));
    await unreadable.sut.execute(CHAT);
    expect(unreadable.outbox.fail).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ reason: "unreadable" }),
      expect.any(Date),
    );
  });

  it("a refusal fails it, with Meta's reason", async () => {
    const { sut, outbox, graph } = setup();
    graph.send.mockRejectedValue(new InstagramApiError(10, 2534022, "outside"));
    await sut.execute(CHAT);
    expect(outbox.fail).toHaveBeenCalledWith(
      expect.anything(),
      { code: 10, reason: "reply_window_closed", details: "outside" },
      expect.any(Date),
    );
  });

  it("a limit of Meta's is tried again later", async () => {
    const { sut, outbox, graph } = setup();
    graph.send.mockRejectedValue(new InstagramApiError(613, null, null));
    await sut.execute(CHAT);
    expect(outbox.reschedule).toHaveBeenCalledWith(
      "message-1",
      expect.any(Date),
    );
    expect(outbox.fail).not.toHaveBeenCalled();
  });

  it("never sends twice what may have arrived", async () => {
    const { sut, outbox, graph } = setup();
    graph.send.mockRejectedValue(new InstagramUnreachableError(true));
    await sut.execute(CHAT);
    expect(outbox.markUncertain).toHaveBeenCalledWith("message-1", DEVICE);
    expect(outbox.reschedule).not.toHaveBeenCalled();
  });

  it("what certainly did not leave is tried again", async () => {
    const { sut, outbox, graph } = setup();
    graph.send.mockRejectedValue(new InstagramUnreachableError(false));
    await sut.execute(CHAT);
    expect(outbox.reschedule).toHaveBeenCalled();
    expect(outbox.markUncertain).not.toHaveBeenCalled();
  });
});
