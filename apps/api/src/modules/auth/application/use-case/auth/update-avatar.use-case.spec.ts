import { UpdateAvatarUseCase } from "./update-avatar.use-case";
import {
  mockUserRepository,
  mockStorageProvider,
  mockLoggerProvider,
} from "@test/mocks";
import { makeUser } from "@test/factories";
import { NotFoundError, BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { AuthProfileBuilder } from "@modules/auth/application/service/auth-profile.builder";

describe("UpdateAvatarUseCase", () => {
  let sut: UpdateAvatarUseCase;
  let userRepository: ReturnType<typeof mockUserRepository>;
  let storageProvider: ReturnType<typeof mockStorageProvider>;
  let loggerProvider: ReturnType<typeof mockLoggerProvider>;
  let profileBuilder: AuthProfileBuilder;

  const file = {
    buffer: Buffer.from("image-data"),
    mimetype: "image/png",
    originalname: "avatar.png",
    size: 4096,
  } as Express.Multer.File;

  beforeEach(() => {
    vi.clearAllMocks();
    userRepository = mockUserRepository();
    storageProvider = mockStorageProvider();
    loggerProvider = mockLoggerProvider();
    profileBuilder = new AuthProfileBuilder();
    sut = new UpdateAvatarUseCase(
      userRepository,
      storageProvider,
      loggerProvider,
      profileBuilder,
    );
  });

  it("uploads the avatar and returns the updated profile", async () => {
    const user = makeUser({ avatarUrl: null });
    const updatedUser = makeUser({
      id: user.id,
      avatarUrl: "https://s3/new-avatar.png",
    });

    userRepository.findById.mockResolvedValue(user);
    storageProvider.upload.mockResolvedValue({
      url: "https://s3/new-avatar.png",
      key: "key",
    });
    userRepository.updateAvatarUrl.mockResolvedValue(updatedUser);

    const result = await sut.execute(user.id, file);

    expect(storageProvider.upload).toHaveBeenCalledWith(
      file.buffer,
      expect.stringMatching(
        new RegExp(`^avatars/${user.id}\\.[0-9a-f]{16}\\.png$`),
      ),
      "image/png",
    );
    expect(userRepository.updateAvatarUrl).toHaveBeenCalledWith(
      user.id,
      "https://s3/new-avatar.png",
    );
    expect(result.avatarUrl).toBe("https://s3/new-avatar.png");
  });

  it("derives the S3 key extension from the validated MIME, never from the filename (SEC-H6)", async () => {
    const user = makeUser({ avatarUrl: null });
    userRepository.findById.mockResolvedValue(user);
    storageProvider.upload.mockResolvedValue({ url: "https://s3/a", key: "k" });
    userRepository.updateAvatarUrl.mockResolvedValue(user);

    await sut.execute(user.id, {
      ...file,
      mimetype: "image/png",
      originalname: "evil.svg",
    } as Express.Multer.File);

    expect(storageProvider.upload).toHaveBeenCalledWith(
      file.buffer,
      expect.stringMatching(/\.png$/),
      "image/png",
    );
  });

  it("writes every upload under a new key, so the old file never shares it", async () => {
    const user = makeUser({ id: "user-1", avatarUrl: null });
    userRepository.findById.mockResolvedValue(user);
    storageProvider.upload.mockResolvedValue({ url: "https://s3/a", key: "k" });
    userRepository.updateAvatarUrl.mockResolvedValue(user);

    await sut.execute("user-1", file);
    await sut.execute("user-1", file);

    const [first, second] = storageProvider.upload.mock.calls.map((c) => c[1]);
    expect(first).not.toBe(second);
  });

  it("deletes the previous upload after saving the new one, whatever its extension", async () => {
    const oldUrl = "https://bucket.s3.amazonaws.com/avatars/user-1.0a0b.jpg";
    const user = makeUser({ id: "user-1", avatarUrl: oldUrl });
    userRepository.findById.mockResolvedValue(user);
    storageProvider.upload.mockResolvedValue({
      url: "https://bucket.s3.amazonaws.com/avatars/user-1.ffff.png",
      key: "k",
    });
    userRepository.updateAvatarUrl.mockResolvedValue(user);

    await sut.execute("user-1", file);

    expect(storageProvider.delete).toHaveBeenCalledWith(
      "avatars/user-1.0a0b.jpg",
    );
    expect(
      userRepository.updateAvatarUrl.mock.invocationCallOrder[0],
    ).toBeLessThan(storageProvider.delete.mock.invocationCallOrder[0] ?? 0);
  });

  it("replaces a Google picture without deleting anything", async () => {
    const user = makeUser({
      id: "user-1",
      avatarUrl: "https://lh3.googleusercontent.com/a/picture",
    });
    userRepository.findById.mockResolvedValue(user);
    storageProvider.upload.mockResolvedValue({ url: "https://s3/a", key: "k" });
    userRepository.updateAvatarUrl.mockResolvedValue(user);

    await sut.execute("user-1", file);

    expect(storageProvider.delete).not.toHaveBeenCalled();
  });

  it("never deletes another user's file", async () => {
    const user = makeUser({
      id: "user-1",
      avatarUrl: "https://bucket.s3.amazonaws.com/avatars/user-2.png",
    });
    userRepository.findById.mockResolvedValue(user);
    storageProvider.upload.mockResolvedValue({ url: "https://s3/a", key: "k" });
    userRepository.updateAvatarUrl.mockResolvedValue(user);

    await sut.execute("user-1", file);

    expect(storageProvider.delete).not.toHaveBeenCalled();
  });

  it("keeps the old file when saving the new photo fails", async () => {
    userRepository.findById.mockResolvedValue(
      makeUser({
        id: "user-1",
        avatarUrl: "https://bucket.s3.amazonaws.com/avatars/user-1.0a0b.png",
      }),
    );
    storageProvider.upload.mockResolvedValue({ url: "https://s3/a", key: "k" });
    userRepository.updateAvatarUrl.mockRejectedValue(new Error("db down"));

    await expect(sut.execute("user-1", file)).rejects.toThrow("db down");
    expect(storageProvider.delete).not.toHaveBeenCalled();
  });

  it("rejects a MIME outside the allowlist even if the middleware was bypassed", async () => {
    userRepository.findById.mockResolvedValue(makeUser());

    await expect(
      sut.execute("user-1", {
        ...file,
        mimetype: "image/svg+xml",
        originalname: "x.png",
      } as Express.Multer.File),
    ).rejects.toMatchObject({ code: ErrorCodes.FILE_INVALID_TYPE });
    expect(storageProvider.upload).not.toHaveBeenCalled();
  });

  it("throws NotFoundError when the user does not exist", async () => {
    userRepository.findById.mockResolvedValue(null);

    await expect(sut.execute("missing", file)).rejects.toThrow(NotFoundError);
    await expect(sut.execute("missing", file)).rejects.toMatchObject({
      code: ErrorCodes.USER_NOT_FOUND,
    });
  });

  it("throws BadRequestError when no file is provided", async () => {
    userRepository.findById.mockResolvedValue(makeUser());

    await expect(
      sut.execute("user-1", undefined as unknown as Express.Multer.File),
    ).rejects.toThrow(BadRequestError);
  });
});
