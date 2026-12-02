import {
  eventTypes,
  seedInstagram,
} from "@modules/instagram/test/instagram.seed";
import type { SaveInteractionData } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import { ErrorCodes } from "@shared/error/error-codes";
import { noTestDatabase } from "@test/database";
import { PrismaInstagramInteractionsRepository } from "./prisma-instagram-interactions.repository";

describe.skipIf(noTestDatabase)("PrismaInstagramInteractionsRepository", () => {
  const sut = new PrismaInstagramInteractionsRepository();
  let target: Awaited<ReturnType<typeof seedInstagram>>;

  beforeEach(async () => {
    target = await seedInstagram();
  });
  afterEach(() => target.remove());

  const comment = (
    overrides: Partial<SaveInteractionData> = {},
  ): SaveInteractionData => ({
    kind: "COMMENT",
    commentId: "c1",
    mediaId: "p1",
    parentId: null,
    authorId: "a1",
    username: "ana",
    text: "quanto custa?",
    permalink: "https://www.instagram.com/p/x/",
    isOurs: false,
    occurredAt: new Date(),
    ...overrides,
  });

  it("saves each one once, tells only about the others' ones", async () => {
    expect(await sut.save(target, comment())).toBe(true);
    expect(await sut.save(target, comment())).toBe(false);
    await sut.save(target, comment({ commentId: "c2", isOurs: true }));
    await sut.save(
      target,
      comment({
        kind: "MENTION",
        commentId: null,
        mediaId: "p9",
        permalink: null,
      }),
    );
    const listed = await sut.list([target.deviceId], { limit: 10 });
    expect(listed.map((one) => one.kind).sort()).toEqual([
      "COMMENT",
      "MENTION",
    ]);
    expect(
      await sut.existsInternal(target.deviceId, "MENTION", "media:p9"),
    ).toBe(true);
    expect(await sut.findPermalinkInternal(target.deviceId, "p1")).toBe(
      "https://www.instagram.com/p/x/",
    );
    expect(await eventTypes(target.deviceId)).toEqual([
      "interaction.received",
      "interaction.received",
    ]);
  });

  it("pages newest first, and filters by kind", async () => {
    for (let minute = 1; minute <= 3; minute++) {
      await sut.save(
        target,
        comment({
          commentId: `c${minute}`,
          occurredAt: new Date(Date.UTC(2026, 11, 1, 0, minute)),
        }),
      );
    }
    const [newest, middle] = await sut.list([target.deviceId], { limit: 2 });
    const older = await sut.list([target.deviceId], {
      before: { occurredAt: middle!.occurredAt, id: middle!.id },
      limit: 10,
    });
    expect(newest!.commentId).toBe("c3");
    expect(older.map((one) => one.commentId)).toEqual(["c1"]);
    expect(
      await sut.list([target.deviceId], { kind: "MENTION", limit: 10 }),
    ).toEqual([]);
  });

  it("one private answer may be live; a failed one frees it; keys are kept", async () => {
    await sut.save(target, comment());
    const [interaction] = await sut.list([target.deviceId], { limit: 1 });
    const start = (key: string, kind: "PUBLIC" | "PRIVATE" = "PRIVATE") =>
      sut.startReply({
        deviceId: target.deviceId,
        interactionId: interaction!.id,
        kind,
        idempotencyKey: key,
        requestHash: key,
        text: "obrigado",
        source: "dashboard",
        sentByUserId: null,
      });
    const first = await start("r-1");
    expect(first.isNew).toBe(true);
    expect((await start("r-1")).isNew).toBe(false);
    await expect(start("r-2")).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
    });
    await sut.finishReply(first.reply.id, {
      status: "FAILED",
      externalId: null,
      errorReason: "rate_limited",
    });
    expect((await start("r-3")).isNew).toBe(true);
    const publicReply = await start("r-4", "PUBLIC");
    await sut.finishReply(publicReply.reply.id, {
      status: "SERVER_ACK",
      externalId: "c-ours",
      errorReason: null,
    });
    expect(await sut.isOurReplyInternal(target.deviceId, "c-ours")).toBe(true);
    expect(
      (await sut.findReplyByKey(target.deviceId, "r-4"))?.interactionId,
    ).toBe(interaction!.id);
    expect(
      (await sut.find(target.deviceId, interaction!.id))?.toJSON(new Date())
        .replies,
    ).toHaveLength(3);

    // "r-3" is still SENDING: only one older than the cut becomes UNCERTAIN.
    expect(
      await sut.settleStaleRepliesInternal(new Date(Date.now() - 60_000)),
    ).toBe(0);
    expect(
      await sut.settleStaleRepliesInternal(new Date(Date.now() + 1000)),
    ).toBe(1);
    expect((await sut.findReplyByKey(target.deviceId, "r-3"))?.status).toBe(
      "UNCERTAIN",
    );
    // An uncertain private answer still holds its place: never twice.
    await expect(start("r-5")).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
    });
  });

  it("an answer cannot belong to another device than what it answers", async () => {
    await sut.save(target, comment());
    const [interaction] = await sut.list([target.deviceId], { limit: 1 });
    const other = await seedInstagram();
    try {
      await expect(
        sut.startReply({
          deviceId: other.deviceId,
          interactionId: interaction!.id,
          kind: "PUBLIC",
          idempotencyKey: "k",
          requestHash: "h",
          text: "x",
          source: "api",
          sentByUserId: null,
        }),
      ).rejects.toBeDefined();
    } finally {
      await other.remove();
    }
  });

  it("hides, and purges what is old", async () => {
    await sut.save(target, comment());
    const [interaction] = await sut.list([target.deviceId], { limit: 1 });
    await sut.setHidden(target.deviceId, interaction!.id, true);
    expect(
      (await sut.find(target.deviceId, interaction!.id))?.toJSON(new Date())
        .isHidden,
    ).toBe(true);
    expect(await sut.purge(new Date(Date.now() + 1000))).toBe(1);
  });
});
