import { describe, expect, it } from "vitest";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { isOutcomeUnknown } from "./officialDeviceForm";

describe("isOutcomeUnknown", () => {
  it("is unknown with no answer, but not when the official API is off", () => {
    expect(isOutcomeUnknown(new AppError("x", "NETWORK_ERROR", 0))).toBe(true);
    expect(
      isOutcomeUnknown(new AppError("x", ErrorCodes.OFFICIAL_DISABLED, 503)),
    ).toBe(false);
    expect(
      isOutcomeUnknown(
        new AppError("x", ErrorCodes.OFFICIAL_TOKEN_INVALID, 422),
      ),
    ).toBe(false);
  });
});
