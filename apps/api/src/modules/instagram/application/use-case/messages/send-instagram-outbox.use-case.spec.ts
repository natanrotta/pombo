import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import type {
  InstagramOutgoing,
  InstagramSendable,
} from "@modules/instagram/domain/provider/instagram-graph-api.interface";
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
  outgoing: { kind: "text", text: "oi" },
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
      claimed({ outgoing: { kind: "text", text: "oi", replyToMid: "m-9" } }),
    );
    await sut.execute(CHAT);
    expect(graph.send).toHaveBeenCalledWith(
      expect.objectContaining({ instagramId: "17841473733036743" }),
      "998877",
      { kind: "text", text: "oi" },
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
        outgoing: {
          kind: "file",
          type: "image",
          source: { storageKey: "instagram/device-1/a.jpg" },
        },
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
      { kind: "file", type: "image", url: "https://bucket/signed" },
      null,
    );
  });

  it.each([
    [
      "a file from a URL, as Meta's kind of file",
      { kind: "file", type: "file", source: { url: "https://x.com/a.pdf" } },
      { kind: "file", type: "file", url: "https://x.com/a.pdf" },
    ],
    ["the heart", { kind: "heart" }, { kind: "heart" }],
    [
      "quick replies",
      {
        kind: "text",
        text: "Qual?",
        quickReplies: [{ title: "A", payload: "a" }],
      },
      {
        kind: "text",
        text: "Qual?",
        quickReplies: [{ title: "A", payload: "a" }],
      },
    ],
    [
      "a button template",
      {
        kind: "links",
        text: "Veja",
        buttons: [{ title: "Abrir", url: "https://x.com" }],
      },
      {
        kind: "links",
        text: "Veja",
        buttons: [{ title: "Abrir", url: "https://x.com" }],
      },
    ],
  ] satisfies [string, InstagramOutgoing, InstagramSendable][])(
    "sends %s",
    async (_name, outgoing, sent) => {
      const { sut, graph } = setup(claimed({ outgoing }));
      await sut.execute(CHAT);
      expect(graph.send).toHaveBeenCalledWith(
        expect.anything(),
        "998877",
        sent,
        null,
      );
    },
  );

  it("a reaction is a reaction at Meta, and has no id to save", async () => {
    const { sut, graph, outbox } = setup(
      claimed({ outgoing: { kind: "reaction", mid: "m-9", react: false } }),
    );
    await sut.execute(CHAT);
    expect(graph.react).toHaveBeenCalledWith(
      expect.anything(),
      "998877",
      "m-9",
      false,
    );
    expect(graph.send).not.toHaveBeenCalled();
    expect(outbox.complete).toHaveBeenCalledWith(
      expect.objectContaining({ id: "message-1" }),
      null,
    );
  });

  it("a reaction whose result is lost is never sent again by itself", async () => {
    const { sut, graph, outbox } = setup(
      claimed({ outgoing: { kind: "reaction", mid: "m-9", react: true } }),
    );
    graph.react.mockRejectedValue(new InstagramUnreachableError(true));
    await sut.execute(CHAT);
    expect(outbox.markUncertain).toHaveBeenCalledWith("message-1", DEVICE);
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
