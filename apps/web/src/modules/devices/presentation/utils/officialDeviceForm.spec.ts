import { describe, expect, it } from "vitest";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { isOutcomeUnknown, validateToken } from "./officialDeviceForm";

const text = (length: number) => "a".repeat(length);

describe("validateToken", () => {
  it.each<[string, string | null]>([
    [" ", "required"],
    [` ${text(19)} `, "notAToken"],
    [` ${text(20)}\n`, null],
    [text(1000), null],
    [text(1001), "notAToken"],
    [`${text(20)} ${text(20)}`, "notAToken"],
  ])("'%s' → %s", (value, problem) => {
    expect(validateToken(value)).toBe(problem);
  });
});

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
