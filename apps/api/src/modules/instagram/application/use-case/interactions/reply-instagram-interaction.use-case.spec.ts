import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { makeInteraction } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import {
  mockInstagramInboxRepository,
  mockInstagramInteractionsRepository,
} from "@modules/instagram/test/mock-instagram.repositories";
import { ConflictError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { fakeContentCipher } from "@test/mocks";
import {
  type ReplyInstagramInteractionInput,
  ReplyInstagramInteractionUseCase,
} from "./reply-instagram-interaction.use-case";

function setup(interaction = makeInteraction()) {
  const context = makeInstagramContext();
  const interactions = mockInstagramInteractionsRepository();
  interactions.find.mockResolvedValue(interaction);
  interactions.startReply.mockImplementation(async (data) => ({
    reply: {
      id: "reply-1",
      kind: data.kind,
      text: data.text,
      source: data.source,
      status: "SENDING",
      requestHash: data.requestHash,
      errorReason: null,
      createdAt: new Date(),
    },
    isNew: true,
  }));
  const inbox = mockInstagramInboxRepository();
  const sut = new ReplyInstagramInteractionUseCase(
    context.instagram,
    interactions,
    inbox,
    context.graph,
    fakeContentCipher(),
  );
  return { ...context, interactions, inbox, interaction, sut };
}

const input = (
  interactionId: string,
  overrides: Partial<ReplyInstagramInteractionInput> = {},
): ReplyInstagramInteractionInput => ({
  accountId: "account-1",
  deviceId: "device-1",
  interactionId,
  reply: { kind: "PUBLIC", text: "Obrigado!" },
  idempotencyKey: "key-1",
  source: "dashboard",
  userId: "user-1",
  ...overrides,
});

describe("ReplyInstagramInteractionUseCase", () => {
  it("answers a comment under it, and keeps Meta's id", async () => {
    const { sut, graph, interactions, interaction } = setup();
    await sut.execute(input(interaction.id));
    expect(interactions.startReply).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "PUBLIC",
        text: "Obrigado!",
        sentByUserId: "user-1",
      }),
    );
    expect(graph.replyToComment).toHaveBeenCalledWith(
      expect.anything(),
      interaction.commentId,
      "Obrigado!",
    );
    expect(interactions.finishReply).toHaveBeenCalledWith("reply-1", {
      status: "SERVER_ACK",
      externalId: "comment-2",
      errorReason: null,
    });
  });

  it("an answer in public is ours in the chat of what it answers", async () => {
    const { sut, inbox, interaction } = setup();
    await sut.execute(input(interaction.id));
    expect(inbox.savePublicReply).toHaveBeenCalledWith(
      expect.objectContaining({ deviceId: "device-1" }),
      expect.objectContaining({
        interactionId: interaction.id,
        commentId: "comment-2",
        text: "Obrigado!",
        source: "dashboard",
        sentByUserId: "user-1",
      }),
    );
    expect(inbox.saveSentMessage).not.toHaveBeenCalled();
  });

  it("answers a mention in the post where it was made", async () => {
    const mention = makeInteraction({
      kind: "MENTION",
      commentId: null,
      mediaId: "p9",
    });
    const { sut, graph } = setup(mention);
    await sut.execute(input(mention.id));
    expect(graph.replyToMention).toHaveBeenCalledWith(
      expect.anything(),
      "p9",
      null,
      "Obrigado!",
    );
  });

  it("a private answer starts the chat with who commented", async () => {
    const { sut, graph, inbox, interaction } = setup();
    await sut.execute(
      input(interaction.id, { reply: { kind: "PRIVATE", text: "Te chamei" } }),
    );
    expect(graph.privateReply).toHaveBeenCalledWith(
      expect.anything(),
      interaction.commentId,
      "Te chamei",
    );
    expect(inbox.saveSentMessage).toHaveBeenCalledWith(
      expect.objectContaining({ deviceId: "device-1" }),
      expect.objectContaining({
        person: "998877",
        interactionId: interaction.id,
        username: "ana",
        mid: "mid-private",
        source: "dashboard",
      }),
    );
    expect(inbox.savePublicReply).not.toHaveBeenCalled();
  });

  it("refuses what Meta no longer allows, before asking", async () => {
    const old = makeInteraction({
      occurredAt: new Date(Date.now() - 8 * 86_400_000),
    });
    const { sut, graph, interactions } = setup(old);
    await expect(
      sut.execute(input(old.id, { reply: { kind: "PRIVATE", text: "x" } })),
    ).rejects.toMatchObject({ code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE });
    expect(interactions.startReply).not.toHaveBeenCalled();
    expect(graph.privateReply).not.toHaveBeenCalled();
  });

  const privateReply = (
    status: "SERVER_ACK" | "UNCERTAIN" | "SENDING" | "FAILED",
  ) => ({
    id: `reply-${status}`,
    kind: "PRIVATE" as const,
    text: "Te chamei",
    source: "dashboard" as const,
    status,
    requestHash: "h",
    errorReason: null,
    createdAt: new Date(),
  });

  it.each(["SERVER_ACK", "UNCERTAIN", "SENDING"] as const)(
    "a second private answer, after one %s, is refused before anything leaves",
    async (status) => {
      const answered = makeInteraction({ replies: [privateReply(status)] });
      const { sut, graph, interactions } = setup(answered);
      await expect(
        sut.execute(
          input(answered.id, { reply: { kind: "PRIVATE", text: "de novo" } }),
        ),
      ).rejects.toMatchObject({
        code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
      });
      expect(interactions.startReply).not.toHaveBeenCalled();
      expect(graph.privateReply).not.toHaveBeenCalled();
    },
  );

  it("a failed private answer frees it, and public answers have no limit", async () => {
    const failed = makeInteraction({ replies: [privateReply("FAILED")] });
    const again = setup(failed);
    await again.sut.execute(
      input(failed.id, { reply: { kind: "PRIVATE", text: "de novo" } }),
    );
    expect(again.graph.privateReply).toHaveBeenCalledOnce();

    const answered = makeInteraction({ replies: [privateReply("SERVER_ACK")] });
    const inPublic = setup(answered);
    await inPublic.sut.execute(input(answered.id));
    expect(inPublic.graph.replyToComment).toHaveBeenCalledOnce();
  });

  it("two private answers at once: the database takes one, and the other leaves nothing", async () => {
    const { sut, graph, interactions, interaction } = setup();
    interactions.startReply.mockRejectedValue(
      new ConflictError(
        "taken",
        undefined,
        ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
      ),
    );
    await expect(
      sut.execute(
        input(interaction.id, { reply: { kind: "PRIVATE", text: "x" } }),
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE });
    expect(graph.privateReply).not.toHaveBeenCalled();
    expect(interactions.finishReply).not.toHaveBeenCalled();
  });

  it("a token limited to some recipients answers nothing", async () => {
    const { sut, interaction, interactions } = setup();
    await expect(
      sut.execute(input(interaction.id, { allowedRecipients: ["chat-1"] })),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    expect(interactions.startReply).not.toHaveBeenCalled();
  });

  it("the same request again posts nothing, and a different one with its key is refused", async () => {
    const { sut, graph, interactions, interaction } = setup();
    interactions.findReplyByKey.mockResolvedValue({
      id: "reply-1",
      interactionId: interaction.id,
      kind: "PUBLIC",
      text: "Obrigado!",
      source: "dashboard",
      status: "SERVER_ACK",
      requestHash:
        "hash:" + JSON.stringify([interaction.id, "PUBLIC", "Obrigado!"]),
      errorReason: null,
      createdAt: new Date(),
    });
    await expect(sut.execute(input(interaction.id))).resolves.toMatchObject({
      id: interaction.id,
    });
    expect(graph.replyToComment).not.toHaveBeenCalled();
    await expect(
      sut.execute(
        input(interaction.id, { reply: { kind: "PUBLIC", text: "outro" } }),
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT });
  });

  it.each([
    ["FAILED", ErrorCodes.META_REQUEST_FAILED, 422],
    ["UNCERTAIN", ErrorCodes.META_UNAVAILABLE, 503],
    ["SENDING", ErrorCodes.META_UNAVAILABLE, 503],
  ] as const)(
    "the same request after a %s answer says so again, and asks Meta nothing",
    async (status, code, statusCode) => {
      const { sut, graph, interactions, interaction } = setup();
      interactions.findReplyByKey.mockResolvedValue({
        id: "reply-1",
        interactionId: interaction.id,
        kind: "PUBLIC",
        text: "Obrigado!",
        source: "dashboard",
        status,
        requestHash:
          "hash:" + JSON.stringify([interaction.id, "PUBLIC", "Obrigado!"]),
        errorReason: status === "FAILED" ? "invalid_request" : null,
        createdAt: new Date(),
      });
      await expect(sut.execute(input(interaction.id))).rejects.toMatchObject({
        code,
        statusCode,
      });
      expect(graph.replyToComment).not.toHaveBeenCalled();
      expect(interactions.startReply).not.toHaveBeenCalled();
    },
  );

  it("a refusal fails the answer; a lost answer stays uncertain", async () => {
    const refused = setup();
    refused.graph.replyToComment.mockRejectedValue(
      new InstagramApiError(100, null, null),
    );
    await expect(
      refused.sut.execute(input(refused.interaction.id)),
    ).rejects.toBeInstanceOf(InstagramApiError);
    expect(refused.inbox.savePublicReply).not.toHaveBeenCalled();
    expect(refused.interactions.finishReply).toHaveBeenCalledWith("reply-1", {
      status: "FAILED",
      externalId: null,
      errorReason: "invalid_request",
    });

    const lost = setup();
    lost.graph.replyToComment.mockRejectedValue(
      new InstagramUnreachableError(true),
    );
    await expect(
      lost.sut.execute(input(lost.interaction.id)),
    ).rejects.toBeInstanceOf(InstagramUnreachableError);
    expect(lost.interactions.finishReply).toHaveBeenCalledWith("reply-1", {
      status: "UNCERTAIN",
      externalId: null,
      errorReason: null,
    });
  });

  it("Meta saying the private answer is over is told as such", async () => {
    const { sut, graph, interaction } = setup();
    graph.privateReply.mockRejectedValue(
      new InstagramApiError(100, 2534025, null),
    );
    await expect(
      sut.execute(
        input(interaction.id, { reply: { kind: "PRIVATE", text: "x" } }),
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE });
  });
});
