import {
  isUploadId,
  isUploadUsable,
  uploadKey,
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

  it("takes only our own ids for one, never a piece of a path", () => {
    expect(isUploadId("3f2b8c1e-5d4a-4b6f-9a7e-0c1d2e3f4a5b")).toBe(true);
    expect(isUploadId("../other-account/3f2b8c1e")).toBe(false);
    expect(isUploadId("3f2b8c1e-5d4a-4b6f-9a7e-0c1d2e3f4a5b/x")).toBe(false);
    expect(isUploadId("")).toBe(false);
  });
});
