import { RemoveAvatarUseCase } from "./remove-avatar.use-case";
import {
  mockUserRepository,
  mockStorageProvider,
  mockLoggerProvider,
} from "@test/mocks";
import { makeUser } from "@test/factories";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { AuthProfileBuilder } from "@modules/auth/application/service/auth-profile.builder";

const OWN_URL = "https://bucket.s3.amazonaws.com/avatars/user-1.ab12cd34.png";

describe("RemoveAvatarUseCase", () => {
  let sut: RemoveAvatarUseCase;
  let userRepository: ReturnType<typeof mockUserRepository>;
  let storageProvider: ReturnType<typeof mockStorageProvider>;

  beforeEach(() => {
    vi.clearAllMocks();
    userRepository = mockUserRepository();
    storageProvider = mockStorageProvider();
    sut = new RemoveAvatarUseCase(
      userRepository,
      storageProvider,
      mockLoggerProvider(),
      new AuthProfileBuilder(),
    );
  });

  const withPhoto = (avatarUrl: string) => {
    userRepository.findById.mockResolvedValue(
      makeUser({ id: "user-1", avatarUrl }),
    );
    userRepository.clearAvatarUrlIf.mockResolvedValue(
      makeUser({ id: "user-1", avatarUrl: null }),
    );
  };

  it("clears the photo it read, then deletes that file", async () => {
    withPhoto(OWN_URL);

    const result = await sut.execute("user-1");

    expect(userRepository.clearAvatarUrlIf).toHaveBeenCalledWith(
      "user-1",
      OWN_URL,
    );
    expect(storageProvider.delete).toHaveBeenCalledWith(
      "avatars/user-1.ab12cd34.png",
    );
    expect(result.avatarUrl).toBeNull();
  });

  it("deletes the user's own file whatever its extension", async () => {
    withPhoto("https://bucket.s3.amazonaws.com/avatars/user-1.99ff.webp");

    await sut.execute("user-1");

    expect(storageProvider.delete).toHaveBeenCalledWith(
      "avatars/user-1.99ff.webp",
    );
  });

  it("leaves a photo uploaded in the meantime alone, and returns it", async () => {
    const newUrl = "https://bucket.s3.amazonaws.com/avatars/user-1.new.png";
    userRepository.findById
      .mockResolvedValueOnce(makeUser({ id: "user-1", avatarUrl: OWN_URL }))
      .mockResolvedValueOnce(makeUser({ id: "user-1", avatarUrl: newUrl }));
    userRepository.clearAvatarUrlIf.mockResolvedValue(null);

    const result = await sut.execute("user-1");

    expect(storageProvider.delete).not.toHaveBeenCalled();
    expect(result.avatarUrl).toBe(newUrl);
  });

  it("does not delete anything when clearing the photo fails", async () => {
    withPhoto(OWN_URL);
    userRepository.clearAvatarUrlIf.mockRejectedValue(new Error("db down"));

    await expect(sut.execute("user-1")).rejects.toThrow("db down");
    expect(storageProvider.delete).not.toHaveBeenCalled();
  });

  it("clears a Google picture without touching the bucket", async () => {
    withPhoto("https://lh3.googleusercontent.com/a/picture");

    await sut.execute("user-1");

    expect(userRepository.clearAvatarUrlIf).toHaveBeenCalled();
    expect(storageProvider.delete).not.toHaveBeenCalled();
  });

  it("never deletes another user's file", async () => {
    withPhoto("https://bucket.s3.amazonaws.com/avatars/user-2.png");

    await sut.execute("user-1");

    expect(storageProvider.delete).not.toHaveBeenCalled();
  });

  it("does nothing when there is no photo", async () => {
    userRepository.findById.mockResolvedValue(
      makeUser({ id: "user-1", avatarUrl: null }),
    );

    const result = await sut.execute("user-1");

    expect(userRepository.clearAvatarUrlIf).not.toHaveBeenCalled();
    expect(storageProvider.delete).not.toHaveBeenCalled();
    expect(result.avatarUrl).toBeNull();
  });

  it("throws NotFoundError when the user does not exist", async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(sut.execute("missing")).rejects.toThrow(NotFoundError);
    await expect(sut.execute("missing")).rejects.toMatchObject({
      code: ErrorCodes.USER_NOT_FOUND,
    });
  });
});
