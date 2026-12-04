import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import {
  type InstagramWebhookItem,
  readInstagramWebhook,
} from "@modules/instagram/domain/value-object/instagram-webhook";
import {
  makeCredentials,
  makeTarget,
} from "@modules/instagram/test/instagram.factory";
import {
  mockInstagramInboxRepository,
  mockInstagramInteractionsRepository,
} from "@modules/instagram/test/mock-instagram.repositories";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import type { RetryLater } from "@shared/util/retry-later";
import { ApplyInstagramWebhookUseCase } from "./apply-instagram-webhook.use-case";

const ACCOUNT = "17841473733036743";

const items = (
  changes: object[],
  messaging: object[] = [],
): InstagramWebhookItem[] =>
  readInstagramWebhook({
    object: "instagram",
    entry: [{ id: ACCOUNT, time: 1796168963, changes, messaging }],
  })!;
const dm = (rest: object = {}) => ({
  sender: { id: "998877" },
  recipient: { id: ACCOUNT },
  timestamp: 1796168963123,
  message: { mid: "m1", text: "oi", ...rest },
});

function setup(received: InstagramWebhookItem[]) {
  const context = makeInstagramContext();
  const inbox = mockInstagramInboxRepository();
  const interactions = mockInstagramInteractionsRepository();
  const retries = { schedule: vi.fn<RetryLater["schedule"]>() };
  const sut = new ApplyInstagramWebhookUseCase(
    inbox,
    context.accounts,
    interactions,
    context.graph,
    context.logger,
    context.instagram,
    retries as unknown as RetryLater,
  );
  return {
    ...context,
    inbox,
    interactions,
    retries,
    execute: () => sut.execute(received),
  };
}

/** What was started and not waited for, such as the profile. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("ApplyInstagramWebhookUseCase", () => {
  it("saves a message of the device of its account", async () => {
    const { execute, inbox, accounts, retries } = setup(items([], [dm()]));
    await execute();
    expect(accounts.findByInstagramIdInternal).toHaveBeenCalledWith(ACCOUNT);
    expect(accounts.markWebhookReceivedInternal).toHaveBeenCalledWith(
      "device-1",
      expect.any(Date),
    );
    expect(inbox.saveMessage).toHaveBeenCalledExactlyOnceWith(
      makeTarget(),
      expect.objectContaining({ mid: "m1", peer: "998877", isEcho: false }),
      // The first time: an echo that came before its send may still wait.
      { isLastAttempt: false },
    );
    expect(retries.schedule).not.toHaveBeenCalled();
  });

  it("marks our messages as seen or delivered by the person", async () => {
    const receipt = {
      sender: { id: "998877" },
      recipient: { id: ACCOUNT },
      timestamp: 1796168963123,
    };
    const { execute, inbox } = setup(
      items(
        [
          {
            field: "messaging_seen",
            value: { ...receipt, read: { mid: "m5" } },
          },
        ],
        [{ ...receipt, delivery: { mids: ["m4"] } }],
      ),
    );
    await execute();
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
  });

  describe("who wrote", () => {
    const needsProfile = {
      outcome: "done",
      chatId: "chat-1",
      needsProfile: true,
    } as const;

    it("is asked of Meta while the chat has no username, and saved", async () => {
      const { execute, inbox, graph } = setup(items([], [dm()]));
      inbox.saveMessage.mockResolvedValue(needsProfile);
      graph.profile.mockResolvedValue({
        name: "Ana",
        username: "ana",
        pictureUrl: "https://scontent.cdninstagram.com/p.jpg",
      });
      await execute();
      await settled();
      expect(graph.profile).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ instagramId: expect.any(String) }),
        "998877",
      );
      expect(inbox.saveProfile).toHaveBeenCalledExactlyOnceWith(
        "device-1",
        "chat-1",
        { name: "Ana", username: "ana" },
      );
    });

    it("is not asked once the chat has it", async () => {
      const { execute, graph } = setup(items([], [dm()]));
      await execute();
      await settled();
      expect(graph.profile).not.toHaveBeenCalled();
    });

    it("is not waited for: the message is saved and answered while Meta is silent", async () => {
      const { execute, inbox, graph, retries } = setup(items([], [dm()]));
      inbox.saveMessage.mockResolvedValue(needsProfile);
      graph.profile.mockReturnValue(new Promise(() => {})); // never ends
      await expect(execute()).resolves.toBeUndefined();
      expect(inbox.saveMessage).toHaveBeenCalledOnce();
      expect(retries.schedule).not.toHaveBeenCalled();
    });

    it.each([
      ["Meta refuses", () => new InstagramApiError(10, 2018247, null)],
      ["Meta has a limit", () => new InstagramApiError(4, null, null)],
      ["Meta does not answer", () => new InstagramUnreachableError(true)],
    ])(
      "when %s, nothing fails and the next message asks again",
      async (_name, error) => {
        const { execute, inbox, graph, logger, retries } = setup(
          items([], [dm()]),
        );
        inbox.saveMessage.mockResolvedValue(needsProfile);
        graph.profile.mockRejectedValueOnce(error());
        await expect(execute()).resolves.toBeUndefined();
        await settled();
        expect(inbox.saveProfile).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
          { deviceId: "device-1", error: expect.any(String) },
          expect.any(String),
        );
        expect(retries.schedule).not.toHaveBeenCalled();

        graph.profile.mockResolvedValue({
          name: "Ana",
          username: "ana",
          pictureUrl: null,
        });
        await execute();
        await settled();
        expect(inbox.saveProfile).toHaveBeenCalledOnce();
      },
    );

    it("a profile that cannot be saved is only a warning", async () => {
      const { execute, inbox, logger } = setup(items([], [dm()]));
      inbox.saveMessage.mockResolvedValue(needsProfile);
      inbox.saveProfile.mockRejectedValue(new Error("no database"));
      await expect(execute()).resolves.toBeUndefined();
      await settled();
      expect(logger.warn).toHaveBeenCalledOnce();
    });

    it("a device without a usable token asks nothing", async () => {
      const { execute, inbox, graph, accounts } = setup(items([], [dm()]));
      inbox.saveMessage.mockResolvedValue(needsProfile);
      accounts.findCredentialsInternal.mockResolvedValue(
        makeCredentials({ token: null }),
      );
      await execute();
      await settled();
      expect(graph.profile).not.toHaveBeenCalled();
    });
  });

  describe("what is not here yet", () => {
    const edit = items([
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
    /** What `RetryLater` would run later. */
    const again = (retries: ReturnType<typeof setup>["retries"]) =>
      retries.schedule.mock.calls.map(([attempt]) => attempt);

    it("Meta gets its answer, and only that item is tried again", async () => {
      const { execute, inbox, retries } = setup([
        ...items([], [dm()]),
        ...edit,
      ]);
      inbox.saveEdit.mockResolvedValueOnce("unknown");
      await expect(execute()).resolves.toBeUndefined();
      expect(retries.schedule).toHaveBeenCalledOnce();

      // Still not here, and then here.
      inbox.saveEdit.mockResolvedValueOnce("unknown");
      const [attempt] = again(retries);
      await expect(attempt!(false)).resolves.toBe(false);
      await expect(attempt!(false)).resolves.toBe(true);
      expect(inbox.saveEdit).toHaveBeenCalledTimes(3);
      expect(inbox.saveMessage).toHaveBeenCalledOnce();
    });

    it.each([
      [
        "a reaction",
        "saveReaction",
        { reaction: { mid: "m9", action: "react", emoji: "❤" } },
      ],
      ["a receipt", "saveReceipt", { read: { mid: "m9" } }],
    ] as const)("%s is tried again too", async (_name, method, rest) => {
      const { execute, inbox, retries } = setup(
        items(
          [],
          [
            {
              sender: { id: "998877" },
              recipient: { id: ACCOUNT },
              timestamp: 1796168963123,
              ...rest,
            },
          ],
        ),
      );
      inbox[method].mockResolvedValueOnce("unknown");
      await expect(execute()).resolves.toBeUndefined();
      expect(inbox[method]).toHaveBeenCalledOnce();
      expect(retries.schedule).toHaveBeenCalledOnce();
    });

    it("an echo that came before the result of its send is tried again", async () => {
      const { execute, inbox, retries } = setup(items([], [dm()]));
      inbox.saveMessage.mockResolvedValueOnce({
        outcome: "unknown",
        chatId: "chat-1",
        needsProfile: false,
      });
      await execute();
      await expect(again(retries)[0]!(false)).resolves.toBe(true);
      expect(inbox.saveMessage).toHaveBeenCalledTimes(2);
    });

    it("tells the inbox when nothing tries an echo again, so it is kept as typed elsewhere", async () => {
      const { execute, inbox, retries } = setup(items([], [dm()]));
      inbox.saveMessage.mockResolvedValueOnce({
        outcome: "unknown",
        chatId: "chat-1",
        needsProfile: false,
      });
      await execute();
      await again(retries)[0]!(true);
      expect(
        inbox.saveMessage.mock.calls.map(([, , options]) => options),
      ).toEqual([{ isLastAttempt: false }, { isLastAttempt: true }]);
    });

    it("a new attempt that fails is not raised, and says nothing of what it had", async () => {
      const { execute, inbox, retries, logger } = setup(edit);
      inbox.saveEdit.mockResolvedValueOnce("unknown");
      await execute();

      inbox.saveEdit.mockRejectedValueOnce(new TypeError("998877"));
      await expect(again(retries)[0]!(false)).resolves.toBe(false);
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        { kind: "edit", error: "TypeError" },
        expect.any(String),
      );
      expect(JSON.stringify(logger.warn.mock.calls)).not.toMatch(/998877|m9/);
    });
  });

  it("ignores what is about an account that is not a device", async () => {
    const { execute, accounts, inbox, retries } = setup(items([], [dm()]));
    accounts.findByInstagramIdInternal.mockResolvedValue(null);
    await expect(execute()).resolves.toBeUndefined();
    expect(inbox.saveMessage).not.toHaveBeenCalled();
    expect(accounts.markWebhookReceivedInternal).not.toHaveBeenCalled();
    expect(retries.schedule).not.toHaveBeenCalled();
  });

  it("a comment of the account itself is saved as ours", async () => {
    const { execute, interactions } = setup(
      items([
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
    await execute();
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
    const { execute, interactions } = setup(
      items([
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
    await execute();
    expect(interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({ isOurs: true }),
    );
  });

  it("asks Meta about a mention once, and saves it without details if Meta refuses", async () => {
    const payload = items([{ field: "mentions", value: { media_id: "189" } }]);
    const { execute, interactions, graph } = setup(payload);
    await execute();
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
    await refused.execute();
    expect(refused.interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({ kind: "MENTION", text: null }),
    );

    const known = setup(payload);
    known.interactions.existsInternal.mockResolvedValue(true);
    await known.execute();
    expect(known.graph.mention).not.toHaveBeenCalled();
  });

  it("a mention that Meta does not answer makes Meta send it again", async () => {
    const { execute, graph, interactions } = setup(
      items([{ field: "mentions", value: { media_id: "189" } }]),
    );
    graph.mention.mockRejectedValue(new InstagramUnreachableError(true));
    await expect(execute()).rejects.toBeInstanceOf(InstagramUnreachableError);
    expect(interactions.save).not.toHaveBeenCalled();
  });

  it("one that fails does not stop the others, and the first failure is raised", async () => {
    const { execute, inbox } = setup(
      items([], [dm(), dm({ mid: "m2" }), dm({ mid: "m3" })]),
    );
    inbox.saveMessage
      .mockRejectedValueOnce(new Error("no database"))
      .mockRejectedValueOnce(new Error("another one"));
    await expect(execute()).rejects.toThrow("no database");
    expect(inbox.saveMessage).toHaveBeenCalledTimes(3);
  });

  it("an item it cannot read is logged by its field, and the others are applied", async () => {
    const { execute, inbox, logger, retries } = setup(
      items([{ field: "comments", value: { text: "segredo" } }], [dm()]),
    );
    await expect(execute()).resolves.toBeUndefined();
    expect(inbox.saveMessage).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      { field: "comments" },
      expect.any(String),
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("segredo");
    expect(retries.schedule).not.toHaveBeenCalled();
  });

  it("a comment without its author or post asks Meta for them, and goes to its author", async () => {
    const { execute, graph, interactions } = setup(
      items([{ field: "comments", value: { id: "175", text: "quanto?" } }]),
    );
    graph.comment.mockResolvedValue({
      text: "quanto?",
      authorId: "998877",
      username: "ana",
      mediaId: "182",
      parentId: null,
      productType: "REELS",
    });
    await execute();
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
    const { execute, graph, interactions } = setup(
      items([{ field: "comments", value: { id: "176", text: "oi" } }]),
    );
    // A deleted comment: code 100, subcode 33.
    graph.comment.mockRejectedValue(new InstagramApiError(100, 33, null));
    await execute();
    expect(interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({
        commentId: "176",
        authorId: null,
        mediaId: null,
      }),
    );
  });

  it.each([
    ["a limit", () => new InstagramApiError(4, null, null)],
    ["Meta down", () => new InstagramApiError(2, null, null)],
    ["no answer", () => new InstagramUnreachableError(false)],
  ])(
    "a comment that %s keeps from being completed makes Meta send it again, not saved half",
    async (_, error) => {
      const { execute, graph, interactions, accounts } = setup(
        items([{ field: "comments", value: { id: "176", text: "oi" } }]),
      );
      graph.comment.mockRejectedValue(error());
      await expect(execute()).rejects.toBeDefined();
      expect(interactions.save).not.toHaveBeenCalled();
      expect(accounts.setStatusInternal).not.toHaveBeenCalled();
    },
  );

  it("a bad token marks the device, and the comment waits for a new one", async () => {
    const { execute, graph, interactions, accounts } = setup(
      items([{ field: "comments", value: { id: "176", text: "oi" } }]),
    );
    graph.comment.mockRejectedValue(new InstagramApiError(190, null, null));
    await expect(execute()).rejects.toMatchObject({
      reason: "auth_invalid",
    });
    expect(accounts.setStatusInternal).toHaveBeenCalledWith(
      "device-1",
      expect.any(String),
      "auth_invalid",
    );
    expect(interactions.save).not.toHaveBeenCalled();

    const sealed = setup(
      items([{ field: "comments", value: { id: "176", text: "oi" } }]),
    );
    sealed.accounts.findCredentialsInternal.mockResolvedValue(
      makeCredentials({ token: null }),
    );
    await expect(sealed.execute()).rejects.toMatchObject({
      reason: "auth_invalid",
    });
    expect(sealed.graph.comment).not.toHaveBeenCalled();
    expect(sealed.interactions.save).not.toHaveBeenCalled();
  });

  it("a whole comment is not asked of Meta", async () => {
    const { execute, graph } = setup(
      items([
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
    await execute();
    expect(graph.comment).not.toHaveBeenCalled();
  });

  it("a device without a usable token still saves the comment, without its link", async () => {
    const { execute, accounts, interactions } = setup(
      items([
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
    await execute();
    expect(interactions.save).toHaveBeenCalledWith(
      makeTarget(),
      expect.objectContaining({ commentId: "174", permalink: null }),
    );
  });
});
