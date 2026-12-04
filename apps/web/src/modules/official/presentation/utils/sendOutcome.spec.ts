import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  failedSendOf,
  hadNoAnswer,
  isMessageGone,
  provesNotSent,
  withOneRetry,
} from "./sendOutcome";

const error = (code: string, status: number) => new AppError("x", code, status);
const noAnswer = error("NETWORK_ERROR", 0);
const rateLimited = error(ErrorCodes.RATE_LIMIT, 429);
const windowClosed = error(ErrorCodes.WINDOW_CLOSED, 409);
const fileGone = error(ErrorCodes.MEDIA_UNAVAILABLE, 410);

const failedDetails = {
  messageId: "m1",
  chatId: "c1",
  error: {
    reason: "meta_unavailable",
    code: null,
    details: null,
    action: null,
  },
};
const metaRefused = new AppError(
  "x",
  ErrorCodes.META_REQUEST_FAILED,
  422,
  failedDetails,
);
const metaSilent = new AppError(
  "x",
  ErrorCodes.META_UNAVAILABLE,
  503,
  failedDetails,
);

describe("failedSendOf", () => {
  it("is the message the API stored as failed", () => {
    expect(failedSendOf(metaRefused)).toEqual(failedDetails);
    expect(failedSendOf(metaSilent)).toEqual(failedDetails);
  });

  it("is nothing for an error that names no message, or of another code", () => {
    expect(failedSendOf(error(ErrorCodes.META_UNAVAILABLE, 503))).toBeNull();
    expect(
      failedSendOf(
        new AppError("x", ErrorCodes.WINDOW_CLOSED, 409, failedDetails),
      ),
    ).toBeNull();
    expect(failedSendOf(new Error("offline"))).toBeNull();
  });
});

describe("hadNoAnswer", () => {
  it("a 503 that names the failed message is an answer", () => {
    expect(hadNoAnswer(metaSilent)).toBe(false);
    expect(hadNoAnswer(metaRefused)).toBe(false);
    // Meta down with nothing stored says nothing about a send.
    expect(hadNoAnswer(error(ErrorCodes.META_UNAVAILABLE, 503))).toBe(true);
  });
});

describe("provesNotSent", () => {
  it.each([
    ["no answer", noAnswer, false, false],
    ["a 502 of a proxy", error("UNKNOWN_ERROR", 502), false, false],
    ["anything else", new Error("offline"), false, false],
    ["a 429", rateLimited, true, false],
    ["a closed window", windowClosed, true, true],
    ["a file that Meta does not have any more", fileGone, true, true],
  ])("%s", (_name, failure, first, afterNoAnswer) => {
    expect(provesNotSent(failure, false)).toBe(first);
    expect(provesNotSent(failure, true)).toBe(afterNoAnswer);
  });
});

describe("withOneRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The result of a send whose tries fail with these, and then works. */
  async function outcome(...failures: Error[]) {
    const attempt = vi.fn().mockResolvedValue("sent");
    failures.forEach((failure) => attempt.mockRejectedValueOnce(failure));
    const result = withOneRetry(attempt).catch((failure: unknown) => failure);
    await vi.runAllTimersAsync();
    return { result: await result, tries: attempt.mock.calls.length };
  }

  it("tries again once, and only when there was no answer", async () => {
    expect(await outcome(noAnswer)).toEqual({ result: "sent", tries: 2 });
    expect(await outcome(noAnswer, noAnswer)).toEqual({
      result: noAnswer,
      tries: 2,
    });
    expect(await outcome(rateLimited)).toEqual({
      result: rateLimited,
      tries: 1,
    });
  });

  it("the second answer only counts when it proves something", async () => {
    expect((await outcome(noAnswer, rateLimited)).result).toBe(noAnswer);
    expect((await outcome(noAnswer, windowClosed)).result).toBe(windowClosed);
    expect((await outcome(noAnswer, fileGone)).result).toBe(fileGone);
  });

  it("a send stored as failed is not tried again, and is the answer of a second try", async () => {
    expect(await outcome(metaSilent)).toEqual({ result: metaSilent, tries: 1 });
    expect((await outcome(noAnswer, metaSilent)).result).toBe(metaSilent);
  });
});

describe("isMessageGone", () => {
  it("is the API saying that the message does not exist", () => {
    expect(isMessageGone(error(ErrorCodes.MESSAGE_NOT_FOUND, 404))).toBe(true);
  });

  it("is not a 404 of a proxy, nor another error", () => {
    expect(isMessageGone(error("UNKNOWN_ERROR", 404))).toBe(false);
    expect(isMessageGone(noAnswer)).toBe(false);
    expect(isMessageGone(new Error("x"))).toBe(false);
  });
});
