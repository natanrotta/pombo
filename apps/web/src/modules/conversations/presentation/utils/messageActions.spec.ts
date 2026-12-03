import { describe, expect, it } from "vitest";
import {
  makeMessage,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import {
  INSTAGRAM_REACTIONS,
  WHATSAPP_REACTIONS,
  messageActionsOf,
  ourReaction,
  withOurReaction,
  writeStateOf,
  type ActionContext,
} from "./messageActions";

const NOW = Date.parse("2026-01-02T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();

const context = (
  channel: ActionContext["channel"],
  overrides: Partial<ActionContext> = {},
): ActionContext => ({
  channel,
  canWrite: true,
  isWindowOpen: true,
  clockOffset: 0,
  ...overrides,
});

const theirs = makeMessage({ sentAt: at(HOUR) });
const ours = makeMessage({ fromMe: true, senderName: null, sentAt: at(HOUR) });

describe("messageActionsOf", () => {
  it("QR code: the six reactions, a quote and a copy on any message", () => {
    expect(messageActionsOf(theirs, context("WHATSAPP"), NOW)).toEqual({
      reactions: WHATSAPP_REACTIONS,
      canReply: true,
      copyText: "oi",
      deleteScopes: ["me"],
    });
    expect(messageActionsOf(ours, context("WHATSAPP"), NOW)).toMatchObject({
      reactions: WHATSAPP_REACTIONS,
      canReply: true,
      deleteScopes: ["everyone", "me"],
    });
  });

  it("QR code: ours is deleted for everyone only within 60 h (D4), for me always (D9)", () => {
    const old = { ...ours, sentAt: at(61 * HOUR) };
    expect(
      messageActionsOf(old, context("WHATSAPP"), NOW)?.deleteScopes,
    ).toEqual(["me"]);
    expect(
      messageActionsOf(ours, context("WHATSAPP", { canWrite: false }), NOW)
        ?.deleteScopes,
    ).toEqual(["me"]);
  });

  it("QR code: a number that cannot send offers no reaction nor quote", () => {
    expect(
      messageActionsOf(theirs, context("WHATSAPP", { canWrite: false }), NOW),
    ).toEqual({
      reactions: [],
      canReply: false,
      copyText: "oi",
      deleteScopes: ["me"],
    });
  });

  it("official: reacts only to theirs of the last 30 days, in the window", () => {
    const official = context("WHATSAPP_OFFICIAL");
    expect(messageActionsOf(theirs, official, NOW)).toEqual({
      reactions: WHATSAPP_REACTIONS,
      canReply: true,
      copyText: "oi",
      deleteScopes: ["me"],
    });
    // Ours is deleted only for me on an official number (D4, D9).
    expect(messageActionsOf(ours, official, NOW)).toEqual({
      reactions: [],
      canReply: true,
      copyText: "oi",
      deleteScopes: ["me"],
    });
    const old = { ...theirs, sentAt: at(31 * 24 * HOUR) };
    expect(messageActionsOf(old, official, NOW)?.reactions).toEqual([]);
    expect(
      messageActionsOf(
        theirs,
        context("WHATSAPP_OFFICIAL", { isWindowOpen: false }),
        NOW,
      ),
    ).toEqual({
      reactions: [],
      canReply: false,
      copyText: "oi",
      deleteScopes: ["me"],
    });
  });

  it("official: a message Meta has no id of yet is not quoted", () => {
    const sending = { ...ours, waMessageId: null };
    expect(
      messageActionsOf(sending, context("WHATSAPP_OFFICIAL"), NOW)?.canReply,
    ).toBe(false);
  });

  it("Instagram: a heart only to theirs, never to a comment or a postback", () => {
    const instagram = context("INSTAGRAM");
    const direct = { ...theirs, waMessageId: "aWdfZAG1" };
    expect(messageActionsOf(direct, instagram, NOW)).toEqual({
      reactions: INSTAGRAM_REACTIONS,
      canReply: true,
      copyText: "oi",
      deleteScopes: ["me"],
    });
    for (const waMessageId of ["comment:1", "postback:aWd:1700000000000"]) {
      expect(
        messageActionsOf({ ...theirs, waMessageId }, instagram, NOW),
      ).toEqual({
        reactions: [],
        canReply: false,
        copyText: "oi",
        deleteScopes: ["me"],
      });
    }
    expect(
      messageActionsOf({ ...ours, waMessageId: "aWdfZAG2" }, instagram, NOW),
    ).toEqual({
      reactions: [],
      canReply: true,
      copyText: "oi",
      deleteScopes: ["me"],
    });
  });

  it("a deleted message, or a notice, offers nothing", () => {
    const deleted = {
      ...theirs,
      deletedAt: at(0),
      deletedScope: "me" as const,
    };
    expect(messageActionsOf(deleted, context("WHATSAPP"), NOW)).toBeNull();
    expect(
      messageActionsOf({ ...theirs, type: "system" }, context("WHATSAPP"), NOW),
    ).toBeNull();
  });

  it("copies only a text or a caption", () => {
    const photo = makeMessage({
      type: "image",
      sentAt: at(HOUR),
      content: { media: { mimeType: "image/jpeg" } },
    });
    expect(
      messageActionsOf(photo, context("WHATSAPP"), NOW)?.copyText,
    ).toBeNull();
    const blank = { ...theirs, content: { text: "  " } };
    expect(
      messageActionsOf(blank, context("WHATSAPP"), NOW)?.copyText,
    ).toBeNull();
  });

  it("an official message of ours outside the window is only deleted for me", () => {
    expect(
      messageActionsOf(
        { ...ours, content: { media: { mimeType: "image/png" } } },
        context("WHATSAPP_OFFICIAL", { isWindowOpen: false }),
        NOW,
      ),
    ).toEqual({
      reactions: [],
      canReply: false,
      copyText: null,
      deleteScopes: ["me"],
    });
  });
});

describe("withOurReaction", () => {
  const reactions = [
    { emoji: "👍", fromMe: false, senderName: "Ana", reactedAt: at(0) },
    { emoji: "😂", fromMe: true, senderName: null, reactedAt: at(0) },
  ];

  it("puts ours in place of the one the API has: counted once", () => {
    expect(withOurReaction(reactions, "❤️", "t")).toEqual([
      reactions[0],
      { emoji: "❤️", fromMe: true, senderName: null, reactedAt: "t" },
    ]);
    expect(withOurReaction(reactions, "", "t")).toEqual([reactions[0]]);
    expect(withOurReaction(reactions, undefined, "t")).toEqual(reactions);
  });

  it("reads ours from the API", () => {
    expect(ourReaction({ reactions })).toBe("😂");
    expect(ourReaction({ reactions: [reactions[0]] })).toBeNull();
  });
});

describe("writeStateOf", () => {
  it("sends now, queues on a QR code number away, or is blocked", () => {
    expect(writeStateOf(makeWhatsAppDevice())).toBe("now");
    expect(writeStateOf(makeWhatsAppDevice({ status: "DISCONNECTED" }))).toBe(
      "queued",
    );
    expect(writeStateOf(makeWhatsAppDevice({ status: "BANNED" }))).toBe(
      "blocked",
    );
    expect(writeStateOf(makeOfficialDevice())).toBe("now");
  });
});
