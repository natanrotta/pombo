import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import {
  makeCredentials,
  makeTarget,
} from "@modules/instagram/test/instagram.factory";
import {
  mockInstagramInboxRepository,
  mockInstagramInteractionsRepository,
} from "@modules/instagram/test/mock-instagram.repositories";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { PermanentError } from "@shared/error";
import { ProcessInstagramWebhookUseCase } from "./process-instagram-webhook.use-case";

const ACCOUNT = "17841473733036743";

const body = (changes: object[], messaging: object[] = []) =>
  JSON.stringify({
    object: "instagram",
    entry: [{ id: ACCOUNT, time: 1796168963, changes, messaging }],
  });
const dm = (rest: object = {}) => ({
  sender: { id: "998877" },
  recipient: { id: ACCOUNT },
  timestamp: 1796168963123,
  message: { mid: "m1", text: "oi", ...rest },
});

function setup(payload: string, receivedAt = new Date()) {
  const context = makeInstagramContext();
  const inbox = mockInstagramInboxRepository();
  const interactions = mockInstagramInteractionsRepository();
  inbox.findPendingEvent.mockResolvedValue({ payload, receivedAt });
  const sut = new ProcessInstagramWebhookUseCase(
    inbox,
    context.accounts,
    interactions,
    context.graph,
    context.logger,
    context.instagram,
  );
  return { ...context, inbox, interactions, sut };
}

describe("ProcessInstagramWebhookUseCase", () => {
  it("saves a message and completes the event", async () => {
    const { sut, inbox, accounts } = setup(body([], [dm()]));
    await sut.execute("event-1");
    expect(accounts.findByInstagramIdInternal).toHaveBeenCalledWith(ACCOUNT);
    expect(accounts.markWebhookReceivedInternal).toHaveBeenCalledWith(
      "device-1",
      expect.any(Date),
    );
    expect(inbox.saveMessage).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({ mid: "m1", peer: "998877", isEcho: false }),
    );
    expect(inbox.completeEvent).toHaveBeenCalledWith(
      "event-1",
      expect.any(Date),
    );
  });

  it("marks our messages as seen or delivered by the person", async () => {
    const receipt = {
      sender: { id: "998877" },
      recipient: { id: ACCOUNT },
      timestamp: 1796168963123,
    };
    const { sut, inbox } = setup(
      body(
        [
          {
            field: "messaging_seen",
            value: { ...receipt, read: { mid: "m5" } },
          },
        ],
        [{ ...receipt, delivery: { mids: ["m4"] } }],
      ),
    );
    await sut.execute("event-1");
    expect(inbox.saveReceipt).toHaveBeenCalledWith(makeTarget(), {
      peer: "998877",
      status: "DELIVERY_ACK",
      mids: ["m4"],
      watermark: new Date(1796168963123),
    });
    expect(inbox.saveReceipt).toHaveBeenCalledWith(makeTarget(), {
      peer: "998877",
      status: "READ",
      mids: ["m5"],
      watermark: new Date(1796168963123),
    });
    expect(inbox.completeEvent).toHaveBeenCalled();
  });

  it("reads the name of a person until it has one, and a failure loses nothing", async () => {
    const { sut, inbox, graph, logger } = setup(body([], [dm()]));
    inbox.saveMessage.mockResolvedValue({
      outcome: "done",
      chatId: "chat-1",
      needsProfile: true,
    });
    graph.profile.mockRejectedValueOnce(
      new InstagramApiError(10, 2018247, null),
    );
    await sut.execute("event-1");
    expect(inbox.saveProfile).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
    expect(inbox.completeEvent).toHaveBeenCalled();
    graph.profile.mockResolvedValue({
      name: "Ana",
      username: "ana",
      pictureUrl: "https://scontent.cdninstagram.com/p.jpg",
    });
    inbox.completeEvent.mockClear();
    await sut.execute("event-1");
    expect(inbox.saveProfile).toHaveBeenCalledWith("device-1", "chat-1", {
      name: "Ana",
      username: "ana",
    });
  });

  it("asks the profile again while Meta cannot answer, then gives up on it", async () => {
    const recent = setup(body([], [dm()]));
    recent.inbox.saveMessage.mockResolvedValue({
      outcome: "done",
      chatId: "chat-1",
      needsProfile: true,
    });
    recent.graph.profile.mockRejectedValue(new InstagramUnreachableError(true));
    await recent.sut.execute("event-1");
    // Pending: the sweep runs it again, and the message is saved once.
    expect(recent.inbox.completeEvent).not.toHaveBeenCalled();
    recent.graph.profile.mockRejectedValue(
      new InstagramApiError(4, null, null),
    );
    await recent.sut.execute("event-1");
    expect(recent.inbox.completeEvent).not.toHaveBeenCalled();

    const old = setup(body([], [dm()]), new Date(Date.now() - 31 * 60_000));
    old.inbox.saveMessage.mockResolvedValue({
      outcome: "done",
      chatId: "chat-1",
      needsProfile: true,
    });
    old.graph.profile.mockRejectedValue(new InstagramUnreachableError(true));
    await old.sut.execute("event-1");
    expect(old.inbox.completeEvent).toHaveBeenCalled();
  });

  it("waits for what is not here yet, then gives up on it", async () => {
    const payload = body([
      {
        field: "message_edit",
        value: {
          sender: { id: "998877" },
          recipient: { id: ACCOUNT },
          timestamp: 1,
          message_edit: { mid: "m9", text: "x" },
        },
      },
    ]);
    const waiting = setup(payload);
    waiting.inbox.saveEdit.mockResolvedValue("unknown");
    await waiting.sut.execute("event-1");
    expect(waiting.inbox.completeEvent).not.toHaveBeenCalled();

    const old = setup(payload, new Date(Date.now() - 10 * 60_000));
    old.inbox.saveEdit.mockResolvedValue("unknown");
    await old.sut.execute("event-1");
    expect(old.inbox.completeEvent).toHaveBeenCalled();
  });

  it("an account that is not a device waits too", async () => {
    const { sut, accounts, inbox } = setup(body([], [dm()]));
    accounts.findByInstagramIdInternal.mockResolvedValue(null);
    await sut.execute("event-1");
    expect(inbox.saveMessage).not.toHaveBeenCalled();
    expect(inbox.completeEvent).not.toHaveBeenCalled();
  });

  it("a comment of the account itself is saved as ours", async () => {
    const { sut, interactions } = setup(
      body([
        {
          field: "comments",
          value: {
            id: "171",
            text: "obrigado!",
            from: { id: "1", username: "cuidda.demo" },
            media: { id: "181" },
          },
        },
        {
          field: "comments",
          value: {
            id: "172",
            text: "quanto custa?",
            from: { id: "2", username: "ana" },
            media: { id: "181", media_product_type: "REELS" },
          },
        },
      ]),
    );
    interactions.isOurReplyInternal.mockResolvedValue(false);
    await sut.execute("event-1");
    expect(interactions.save).toHaveBeenNthCalledWith(
      1,
      makeTarget(),
      expect.objectContaining({
        commentId: "171",
        isOurs: true,
        permalink: null,
      }),
    );
    expect(interactions.save).toHaveBeenNthCalledWith(
      2,
      makeTarget(),
      expect.objectContaining({
        kind: "COMMENT",
        commentId: "172",
        username: "ana",
        productType: "REELS",
        isOurs: false,
        permalink: "https://www.instagram.com/p/abc/",
      }),
    );
  });

  it("an answer that Pingo posted is ours too", async () => {
    const { sut, interactions } = setup(
      body([
        {
          field: "comments",
          value: {
            id: "173",
            text: "x",
            from: { id: "9" },
            media: { id: "181" },
          },
        },
      ]),
    );
    interactions.isOurReplyInternal.mockResolvedValue(true);
    await sut.execute("event-1");
    expect(interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({ isOurs: true }),
    );
  });

  it("asks Meta about a mention once, and saves it without details if Meta refuses", async () => {
    const payload = body([{ field: "mentions", value: { media_id: "189" } }]);
    const { sut, interactions, graph } = setup(payload);
    await sut.execute("event-1");
    expect(graph.mention).toHaveBeenCalledWith(expect.anything(), "189", null);
    expect(interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({
        kind: "MENTION",
        username: "joao",
        text: "@cuidda.demo olha isso",
      }),
    );

    const refused = setup(payload);
    refused.graph.mention.mockRejectedValue(
      new InstagramApiError(100, null, null),
    );
    await refused.sut.execute("event-1");
    expect(refused.interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({ kind: "MENTION", text: null }),
    );

    const known = setup(payload);
    known.interactions.existsInternal.mockResolvedValue(true);
    await known.sut.execute("event-1");
    expect(known.graph.mention).not.toHaveBeenCalled();
  });

  it("a mention that Meta does not answer is tried again", async () => {
    const { sut, graph, inbox } = setup(
      body([{ field: "mentions", value: { media_id: "189" } }]),
    );
    graph.mention.mockRejectedValue(new InstagramUnreachableError(true));
    await expect(sut.execute("event-1")).rejects.toBeInstanceOf(
      InstagramUnreachableError,
    );
    expect(inbox.completeEvent).not.toHaveBeenCalled();
  });

  it("an item it cannot read goes to the dead letters, after the others", async () => {
    const { sut, inbox } = setup(
      body([{ field: "comments", value: { text: "no id" } }], [dm()]),
    );
    await expect(sut.execute("event-1")).rejects.toBeInstanceOf(PermanentError);
    expect(inbox.saveMessage).toHaveBeenCalled();
  });

  it.each([
    "not json",
    JSON.stringify({ object: "whatsapp_business_account", entry: [] }),
  ])("a body it cannot read is permanent: %s", async (payload) => {
    await expect(setup(payload).sut.execute("event-1")).rejects.toBeInstanceOf(
      PermanentError,
    );
  });

  it("a comment without its author or post asks Meta for them, and goes to its author", async () => {
    const { sut, graph, interactions } = setup(
      body([{ field: "comments", value: { id: "175", text: "quanto?" } }]),
    );
    graph.comment.mockResolvedValue({
      text: "quanto?",
      authorId: "998877",
      username: "ana",
      mediaId: "182",
      parentId: null,
      productType: "REELS",
    });
    await sut.execute("event-1");
    expect(graph.comment).toHaveBeenCalledWith(
      expect.objectContaining({ instagramId: expect.any(String) }),
      "175",
    );
    expect(interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({
        commentId: "175",
        authorId: "998877",
        username: "ana",
        mediaId: "182",
        productType: "REELS",
        text: "quanto?",
      }),
    );
  });

  it("a comment Meta no longer has is saved as it came", async () => {
    const { sut, graph, interactions, inbox } = setup(
      body([{ field: "comments", value: { id: "176", text: "oi" } }]),
    );
    // A deleted comment: code 100, subcode 33.
    graph.comment.mockRejectedValue(new InstagramApiError(100, 33, null));
    await sut.execute("event-1");
    expect(interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({
        commentId: "176",
        authorId: null,
        mediaId: null,
      }),
    );
    expect(inbox.completeEvent).toHaveBeenCalled();
  });

  it.each([
    ["a limit", () => new InstagramApiError(4, null, null)],
    ["Meta down", () => new InstagramApiError(2, null, null)],
    ["no answer", () => new InstagramUnreachableError(false)],
  ])(
    "a comment that %s keeps from being completed is tried again, not saved half",
    async (_, error) => {
      const { sut, graph, interactions, inbox, accounts } = setup(
        body([{ field: "comments", value: { id: "176", text: "oi" } }]),
      );
      graph.comment.mockRejectedValue(error());
      await expect(sut.execute("event-1")).rejects.toBeDefined();
      expect(interactions.save).not.toHaveBeenCalled();
      expect(inbox.completeEvent).not.toHaveBeenCalled();
      expect(accounts.setStatusInternal).not.toHaveBeenCalled();
    },
  );

  it("a bad token marks the device, and the comment waits for a new one", async () => {
    const { sut, graph, interactions, inbox, accounts } = setup(
      body([{ field: "comments", value: { id: "176", text: "oi" } }]),
    );
    graph.comment.mockRejectedValue(new InstagramApiError(190, null, null));
    await expect(sut.execute("event-1")).rejects.toMatchObject({
      reason: "auth_invalid",
    });
    expect(accounts.setStatusInternal).toHaveBeenCalledWith(
      "device-1",
      expect.any(String),
      "auth_invalid",
    );
    expect(interactions.save).not.toHaveBeenCalled();
    expect(inbox.completeEvent).not.toHaveBeenCalled();

    const sealed = setup(
      body([{ field: "comments", value: { id: "176", text: "oi" } }]),
    );
    sealed.accounts.findCredentialsInternal.mockResolvedValue(
      makeCredentials({ token: null }),
    );
    await expect(sealed.sut.execute("event-1")).rejects.toMatchObject({
      reason: "auth_invalid",
    });
    expect(sealed.graph.comment).not.toHaveBeenCalled();
    expect(sealed.interactions.save).not.toHaveBeenCalled();
  });

  it("a whole comment is not asked of Meta", async () => {
    const { sut, graph } = setup(
      body([
        {
          field: "comments",
          value: {
            id: "177",
            text: "x",
            from: { id: "2" },
            media: { id: "1" },
          },
        },
      ]),
    );
    await sut.execute("event-1");
    expect(graph.comment).not.toHaveBeenCalled();
  });

  it("an event already done is skipped", async () => {
    const { sut, inbox } = setup(body([], [dm()]));
    inbox.findPendingEvent.mockResolvedValue(null);
    await sut.execute("event-1");
    expect(inbox.saveMessage).not.toHaveBeenCalled();
  });

  it("a device without a usable token still saves the comment, without its link", async () => {
    const { sut, accounts, interactions } = setup(
      body([
        {
          field: "comments",
          value: {
            id: "174",
            text: "x",
            from: { id: "2" },
            media: { id: "182" },
          },
        },
      ]),
    );
    accounts.findCredentialsInternal.mockResolvedValue(
      makeCredentials({ token: null }),
    );
    await sut.execute("event-1");
    expect(interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({ commentId: "174", permalink: null }),
    );
  });
});
