import { describe, expect, it } from "vitest";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { isInstagramOutcomeUnknown } from "./instagramDeviceForm";

describe("isInstagramOutcomeUnknown", () => {
  it("is unknown with no answer, but not when Instagram is off", () => {
    expect(
      isInstagramOutcomeUnknown(new AppError("x", "NETWORK_ERROR", 0)),
    ).toBe(true);
    expect(
      isInstagramOutcomeUnknown(
        new AppError("x", ErrorCodes.INSTAGRAM_DISABLED, 503),
      ),
    ).toBe(false);
    expect(
      isInstagramOutcomeUnknown(
        new AppError("x", ErrorCodes.INSTAGRAM_TOKEN_INVALID, 422),
      ),
    ).toBe(false);
  });
});
