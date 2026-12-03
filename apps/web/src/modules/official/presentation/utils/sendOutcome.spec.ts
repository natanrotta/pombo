import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { isMessageGone, provesNotSent, withOneRetry } from "./sendOutcome";

const error = (code: string, status: number) => new AppError("x", code, status);
const noAnswer = error("NETWORK_ERROR", 0);
const rateLimited = error(ErrorCodes.RATE_LIMIT, 429);
const windowClosed = error(ErrorCodes.WINDOW_CLOSED, 409);
const fileGone = error(ErrorCodes.MEDIA_UNAVAILABLE, 410);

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
