import { META_ERROR_REASONS, metaErrorRule } from "@pingo/shared-types";
import { ErrorCodes } from "@shared/error/error-codes";
import { MetaApiError, MetaUnreachableError } from "./meta-error";

describe("MetaApiError", () => {
  it("has Meta's text apart, and never in its message", () => {
    const error = new MetaApiError(131026, "5511988887777 is not a user");

    expect(error).toMatchObject({
      statusCode: 422,
      code: ErrorCodes.META_REQUEST_FAILED,
      metaCode: 131026,
      metaDetails: "5511988887777 is not a user",
      reason: "recipient_unavailable",
      canRetry: false,
    });
    expect(error.message).not.toContain("5511988887777");
    expect(JSON.stringify(error)).not.toContain("5511988887777");
  });

  it("cuts a long text", () => {
    expect(new MetaApiError(1, "x".repeat(900)).metaDetails).toHaveLength(500);
  });

  it.each([null, 999999])("does not know the code %s", (code) => {
    expect(new MetaApiError(code, null)).toMatchObject({
      metaCode: code,
      metaDetails: null,
      reason: "unknown_error",
      canRetry: false,
    });
  });

  it.each(
    META_ERROR_REASONS.flatMap((reason) =>
      metaErrorRule(reason)
        .codes.slice(0, 1)
        .map((code) => [reason, code] as const),
    ),
  )("%s (%i) is tried again only if the catalog says so", (reason, code) => {
    const error = new MetaApiError(code, null);
    expect(error.reason).toBe(reason);
    expect(error.canRetry).toBe(
      ["rate_limited", "maintenance", "meta_unavailable"].includes(reason),
    );
    expect(error.mayHaveArrived).toBe(reason === "meta_unavailable");
  });
});

describe("MetaUnreachableError", () => {
  it.each([true, false])("says if it may have arrived: %s", (mayArrive) => {
    expect(new MetaUnreachableError(mayArrive)).toMatchObject({
      statusCode: 503,
      code: ErrorCodes.META_UNAVAILABLE,
      mayHaveArrived: mayArrive,
    });
  });
});
