import { makeInteraction } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { mockInstagramInteractionsRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { HideInstagramInteractionUseCase } from "./hide-instagram-interaction.use-case";

function setup(interaction = makeInteraction()) {
  const context = makeInstagramContext();
  const interactions = mockInstagramInteractionsRepository();
  interactions.find.mockResolvedValue(interaction);
  const sut = new HideInstagramInteractionUseCase(
    context.instagram,
    interactions,
    context.graph,
  );
  return { ...context, interactions, interaction, sut };
}

describe("HideInstagramInteractionUseCase", () => {
  it("hides at Meta, then here", async () => {
    const { sut, graph, interactions, interaction } = setup();
    await sut.execute("account-1", "device-1", interaction.id, true);
    expect(graph.hideComment).toHaveBeenCalledWith(
      expect.anything(),
      interaction.commentId,
      true,
    );
    expect(interactions.setHidden).toHaveBeenCalledWith(
      "device-1",
      interaction.id,
      true,
    );
  });

  it("only a comment on a post", async () => {
    for (const kind of ["LIVE_COMMENT", "MENTION"] as const) {
      const { sut, graph, interaction } = setup(makeInteraction({ kind }));
      await expect(
        sut.execute("account-1", "device-1", interaction.id, true),
      ).rejects.toMatchObject({ code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE });
      expect(graph.hideComment).not.toHaveBeenCalled();
    }
  });

  it("not by a token limited to some recipients", async () => {
    const { sut, graph, interaction } = setup();
    await expect(
      sut.execute("account-1", "device-1", interaction.id, true, ["chat-1"]),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    expect(graph.hideComment).not.toHaveBeenCalled();
  });

  it("nothing changes here when Meta refuses", async () => {
    const { sut, graph, interactions, interaction } = setup();
    graph.hideComment.mockRejectedValue(new Error("refused"));
    await expect(
      sut.execute("account-1", "device-1", interaction.id, true),
    ).rejects.toThrow();
    expect(interactions.setHidden).not.toHaveBeenCalled();
  });
});
