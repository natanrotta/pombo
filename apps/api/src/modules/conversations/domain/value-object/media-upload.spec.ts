import {
  isUploadUsable,
  uploadKey,
  uploadsExpiredBefore,
  uploadUsableUntil,
} from "./media-upload";

describe("media upload", () => {
  const createdAt = new Date("2026-12-02T10:00:00.000Z");

  it("keys the file by account and our id", () => {
    expect(uploadKey("acc-1", "up-1")).toBe("uploads/acc-1/up-1");
  });

  it("can be sent for 24 hours", () => {
    expect(uploadUsableUntil(createdAt).toISOString()).toBe(
      "2026-12-03T10:00:00.000Z",
    );
    expect(
      isUploadUsable(createdAt, new Date("2026-12-03T09:59:59.999Z")),
    ).toBe(true);
    expect(
      isUploadUsable(createdAt, new Date("2026-12-03T10:00:00.000Z")),
    ).toBe(false);
  });

  it("is deleted after 72 hours", () => {
    expect(
      uploadsExpiredBefore(new Date("2026-12-05T10:00:00.000Z")).toISOString(),
    ).toBe(createdAt.toISOString());
  });
});
