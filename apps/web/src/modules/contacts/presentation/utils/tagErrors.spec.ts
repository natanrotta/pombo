import { describe, expect, it } from "vitest";
import { AppError } from "@/core/errors/AppError";
import { tagErrorKey } from "./tagErrors";

describe("tagErrorKey", () => {
  it("says a taken label in place, anything else in a toast", () => {
    expect(tagErrorKey(new AppError("x", "TAG_LABEL_TAKEN", 409))).toBe(
      "tags.errors.labelTaken",
    );
    expect(tagErrorKey(new AppError("x", "TAG_NOT_FOUND", 404))).toBeNull();
    expect(tagErrorKey(new Error("x"))).toBeNull();
  });
});
