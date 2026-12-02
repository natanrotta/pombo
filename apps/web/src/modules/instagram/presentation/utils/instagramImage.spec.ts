import { describe, expect, it } from "vitest";
import { checkInstagramImage, INSTAGRAM_IMAGE_ACCEPT } from "./instagramImage";

const file = (name: string, type: string, size = 100) => ({ name, type, size });

describe("checkInstagramImage", () => {
  it("accepts a JPEG or a PNG, also by its extension", () => {
    expect(checkInstagramImage(file("a.png", "image/png"))).toEqual({
      mimeType: "image/png",
    });
    expect(checkInstagramImage(file("a.jpg", "image/jpg"))).toEqual({
      mimeType: "image/jpeg",
    });
    expect(checkInstagramImage(file("a.JPEG", ""))).toEqual({
      mimeType: "image/jpeg",
    });
  });

  it("refuses what Instagram does not take", () => {
    expect(checkInstagramImage(file("a.webp", "image/webp")).problem).toBe(
      "type",
    );
    expect(checkInstagramImage(file("a.pdf", "application/pdf")).problem).toBe(
      "type",
    );
    expect(checkInstagramImage(file("a.png", "image/png", 0)).problem).toBe(
      "empty",
    );
    expect(
      checkInstagramImage(file("a.png", "image/png", 8 * 1024 * 1024 + 1))
        .problem,
    ).toBe("size");
  });
});

it("offers only what is accepted in the picker", () => {
  expect(INSTAGRAM_IMAGE_ACCEPT).toContain("image/png");
  expect(INSTAGRAM_IMAGE_ACCEPT).toContain(".jpg");
  expect(INSTAGRAM_IMAGE_ACCEPT).not.toContain("webp");
});
