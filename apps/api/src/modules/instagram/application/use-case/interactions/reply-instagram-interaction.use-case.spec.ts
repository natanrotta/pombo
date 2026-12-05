import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { makeInteraction } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { mockInstagramInteractionsRepository } from "@modules/instagram/test/mock-instagram.repositories";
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
  interactions.startReply.mockImplementation(async (_target, data) => ({
    reply: {
      id: "reply-1",
      interactionId: data.interactionId,
      kind: data.kind,
      text: data.text,
      source: data.source,
      status: "PENDING",
      requestHash: data.requestHash,
      errorReason: null,
      createdAt: new Date(),
    },
    isNew: true,
  }));
  const sut = new ReplyInstagramInteractionUseCase(
    context.instagram,
    interactions,
    context.graph,
    fakeContentCipher(),
  );
  return { ...context, interactions, interaction, sut };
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
      expect.objectContaining({ deviceId: "device-1" }),
      expect.objectContaining({
        interactionId: interaction.id,
        kind: "PUBLIC",
        text: "Obrigado!",
        source: "dashboard",
        sentByUserId: "user-1",
      }),
    );
    expect(graph.replyToComment).toHaveBeenCalledWith(
      expect.anything(),
      interaction.commentId,
      "Obrigado!",
    );
    // The answer is a message of the chat of what it answers from the start
    // (`startReply`); Meta's id of the new comment settles it.
    expect(interactions.completeReply).toHaveBeenCalledWith(
      expect.objectContaining({ deviceId: "device-1" }),
      "reply-1",
      { kind: "PUBLIC", commentId: "comment-2" },
      expect.any(Date),
    );
    expect(interactions.failReply).not.toHaveBeenCalled();
  });

  it("an interaction that went away while it was answered is not found", async () => {
    const { sut, graph, interactions, interaction } = setup();
    interactions.startReply.mockResolvedValue(null);
    await expect(sut.execute(input(interaction.id))).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(graph.replyToComment).not.toHaveBeenCalled();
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
    const { sut, graph, interactions, interaction } = setup();
    await sut.execute(
      input(interaction.id, { reply: { kind: "PRIVATE", text: "Te chamei" } }),
    );
    expect(graph.privateReply).toHaveBeenCalledWith(
      expect.anything(),
      interaction.commentId,
      "Te chamei",
    );
    expect(interactions.startReply).toHaveBeenCalledWith(
      expect.objectContaining({ deviceId: "device-1" }),
      expect.objectContaining({
        interactionId: interaction.id,
        kind: "PRIVATE",
        source: "dashboard",
      }),
    );
    // Who got it is what moves the answer to the chat of the person.
    expect(interactions.completeReply).toHaveBeenCalledWith(
      expect.objectContaining({ deviceId: "device-1" }),
      "reply-1",
      { kind: "PRIVATE", mid: "mid-private", person: "998877" },
      expect.any(Date),
    );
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
    status: "SERVER_ACK" | "DELIVERY_ACK" | "PENDING" | "FAILED",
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

  it.each(["SERVER_ACK", "DELIVERY_ACK", "PENDING"] as const)(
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
    expect(interactions.completeReply).not.toHaveBeenCalled();
    expect(interactions.failReply).not.toHaveBeenCalled();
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
    ["PENDING", ErrorCodes.META_UNAVAILABLE, 503],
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

  it("a key that another kind of send used is refused", async () => {
    const { sut, graph, interactions, interaction } = setup();
    interactions.findReplyByKey.mockResolvedValue({
      id: "message-9",
      interactionId: null,
      kind: "PRIVATE",
      text: "Obrigado!",
      source: "dashboard",
      status: "DELIVERY_ACK",
      requestHash: "another",
      errorReason: null,
      createdAt: new Date(),
    });
    await expect(sut.execute(input(interaction.id))).rejects.toMatchObject({
      code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT,
    });
    expect(graph.replyToComment).not.toHaveBeenCalled();
  });

  it("a refusal fails the answer, and so does an answer that was lost", async () => {
    const refused = setup();
    refused.graph.replyToComment.mockRejectedValue(
      new InstagramApiError(100, null, null),
    );
    await expect(
      refused.sut.execute(input(refused.interaction.id)),
    ).rejects.toBeInstanceOf(InstagramApiError);
    expect(refused.interactions.completeReply).not.toHaveBeenCalled();
    expect(refused.interactions.failReply).toHaveBeenCalledWith(
      "device-1",
      "reply-1",
      "invalid_request",
      expect.any(Date),
    );

    // Nobody knows whether Meta posted it: Meta has no idempotency key, so
    // nothing tries it again, and the message says it failed.
    const lost = setup();
    lost.graph.replyToComment.mockRejectedValue(
      new InstagramUnreachableError(true),
    );
    await expect(
      lost.sut.execute(input(lost.interaction.id)),
    ).rejects.toBeInstanceOf(InstagramUnreachableError);
    expect(lost.interactions.completeReply).not.toHaveBeenCalled();
    expect(lost.interactions.failReply).toHaveBeenCalledWith(
      "device-1",
      "reply-1",
      null,
      expect.any(Date),
    );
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
