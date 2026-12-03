import { newAvatarKey, ownAvatarKey } from "./avatar-key";

describe("newAvatarKey", () => {
  it("is unique per upload under the user's prefix", () => {
    const a = newAvatarKey("user-1", "png");
    const b = newAvatarKey("user-1", "png");

    expect(a).toMatch(/^avatars\/user-1\.[0-9a-f]{16}\.png$/);
    expect(a).not.toBe(b);
  });
});

describe("ownAvatarKey", () => {
  it("returns the key of the user's own upload, whatever its extension", () => {
    expect(
      ownAvatarKey(
        "user-1",
        "https://bucket.s3.amazonaws.com/avatars/user-1.ab12.jpg",
      ),
    ).toBe("avatars/user-1.ab12.jpg");
  });

  it("returns null for a Google picture", () => {
    expect(
      ownAvatarKey("user-1", "https://lh3.googleusercontent.com/a/picture"),
    ).toBeNull();
  });

  it("returns null for another user's file, even one sharing the id's start", () => {
    expect(
      ownAvatarKey(
        "user-1",
        "https://bucket.s3.amazonaws.com/avatars/user-12.png",
      ),
    ).toBeNull();
    expect(
      ownAvatarKey(
        "user-1",
        "https://bucket.s3.amazonaws.com/avatars/user-2.png",
      ),
    ).toBeNull();
  });

  it("returns null for something that is not a URL", () => {
    expect(ownAvatarKey("user-1", "not a url")).toBeNull();
  });
});
