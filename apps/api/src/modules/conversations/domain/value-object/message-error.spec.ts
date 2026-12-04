import { metaErrorRule } from "@pingo/shared-types";
import { readMessageError, toMessageError } from "./message-error";

describe("toMessageError", () => {
  it("says what a person can do about a reason of Meta's", () => {
    expect(
      toMessageError({ code: 131047, reason: "window_closed", details: "x" }),
    ).toEqual({
      reason: "window_closed",
      code: 131047,
      details: "x",
      action: metaErrorRule("window_closed").action ?? null,
    });
  });

  it("has nothing to do about a reason that is ours", () => {
    for (const reason of ["interrupted", "expired", "unreadable"] as const) {
      expect(toMessageError({ code: null, reason, details: null })).toEqual({
        reason,
        code: null,
        details: null,
        action: null,
      });
    }
  });
});

describe("readMessageError", () => {
  const row = (
    error_code: number | null,
    error_reason: string | null,
    error_details: string | null = null,
  ) => ({ error_code, error_reason, error_details });

  it("is null for a row with no error", () => {
    expect(readMessageError(row(null, null, "left over"))).toBeNull();
  });

  it("reads a known reason as it is", () => {
    expect(readMessageError(row(null, "interrupted"))).toEqual({
      reason: "interrupted",
      code: null,
      details: null,
      action: null,
    });
    expect(readMessageError(row(131026, "recipient_unavailable", "d"))).toEqual(
      expect.objectContaining({
        reason: "recipient_unavailable",
        code: 131026,
        details: "d",
      }),
    );
  });

  it("an old row with only Meta's code gets the reason of the code", () => {
    expect(readMessageError(row(131047, null))).toMatchObject({
      reason: "window_closed",
      code: 131047,
    });
  });

  it("a word of the connector's that is not in the list reads as unknown, and is kept", () => {
    expect(readMessageError(row(null, "some new word"))).toEqual({
      reason: "unknown_error",
      code: null,
      details: "some new word",
      action: metaErrorRule("unknown_error").action ?? null,
    });
    // Its own details win.
    expect(readMessageError(row(null, "some new word", "why"))).toMatchObject({
      details: "why",
    });
  });
});
