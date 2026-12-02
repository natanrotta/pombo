import { makeInteraction } from "@modules/instagram/test/instagram.factory";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const day = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

describe("InstagramInteraction", () => {
  it("a recent comment can be answered both ways, and hidden", () => {
    const json = makeInteraction({ occurredAt: day(1) }).toJSON(NOW);
    expect(json).toMatchObject({
      canReplyInPublic: true,
      canReplyInPrivate: true,
      canHide: true,
    });
  });

  it("a private answer only within 7 days, and only once", () => {
    expect(makeInteraction({ occurredAt: day(8) }).canReplyInPrivate(NOW)).toBe(
      false,
    );
    const answered = makeInteraction({
      occurredAt: day(1),
      replies: [
        {
          id: "r1",
          kind: "PRIVATE",
          text: "oi",
          source: "dashboard",
          status: "UNCERTAIN",
          requestHash: "h",
          errorReason: null,
          createdAt: day(0),
        },
      ],
    });
    expect(answered.canReplyInPrivate(NOW)).toBe(false);
    const failed = makeInteraction({
      occurredAt: day(1),
      replies: [
        {
          id: "r1",
          kind: "PRIVATE",
          text: "oi",
          source: "dashboard",
          status: "FAILED",
          requestHash: "h",
          errorReason: "rate_limited",
          createdAt: day(0),
        },
      ],
    });
    expect(failed.canReplyInPrivate(NOW)).toBe(true);
  });

  it("a live comment has no public answer and cannot be hidden", () => {
    const live = makeInteraction({ kind: "LIVE_COMMENT" });
    expect(live.canReplyInPublic).toBe(false);
    expect(live.canHide).toBe(false);
  });

  it("a mention is answered in the post, and nothing else", () => {
    const caption = makeInteraction({ kind: "MENTION", commentId: null });
    expect(caption.canReplyInPublic).toBe(true);
    expect(caption.canReplyInPrivate(NOW)).toBe(false);
    expect(caption.canHide).toBe(false);
  });

  it("what the account wrote needs nothing", () => {
    const ours = makeInteraction({ isOurs: true, occurredAt: day(0) });
    expect(ours.toJSON(NOW)).toMatchObject({
      canReplyInPublic: false,
      canReplyInPrivate: false,
    });
  });
});
