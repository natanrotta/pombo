import { describe, expect, it } from "vitest";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  instagramDeviceValidators,
  instagramFieldOfError,
  isInstagramOutcomeUnknown,
  toRegisterInstagramInput,
} from "./instagramDeviceForm";

describe("instagramDeviceValidators", () => {
  it("asks for an id of digits and a whole token", () => {
    expect(instagramDeviceValidators.instagramId?.("@loja", {} as never)).toBe(
      "notAnId",
    );
    expect(
      instagramDeviceValidators.instagramId?.("17841400000", {} as never),
    ).toBeNull();
    expect(instagramDeviceValidators.token?.("short", {} as never)).toBe(
      "notAToken",
    );
    expect(instagramDeviceValidators.name?.(" ", {} as never)).toBe("required");
  });
});

describe("toRegisterInstagramInput", () => {
  it("trims every field", () => {
    expect(
      toRegisterInstagramInput({
        name: " Loja ",
        instagramId: " 1784140 ",
        token: ` ${"a".repeat(20)}\n`,
      }),
    ).toEqual({ name: "Loja", instagramId: "1784140", token: "a".repeat(20) });
  });
});

describe("instagramFieldOfError", () => {
  it("puts the answer of the API next to its field", () => {
    const error = (code: string) => new AppError("x", code, 422);
    expect(
      instagramFieldOfError(error(ErrorCodes.INSTAGRAM_TOKEN_INVALID)),
    ).toBe("token");
    expect(
      instagramFieldOfError(error(ErrorCodes.INSTAGRAM_ALREADY_REGISTERED)),
    ).toBe("instagramId");
    expect(instagramFieldOfError(error(ErrorCodes.DEVICE_NAME_TAKEN))).toBe(
      "name",
    );
    expect(instagramFieldOfError(new Error("x"))).toBeUndefined();
  });
});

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
