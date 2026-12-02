import { Readable } from "node:stream";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockStorageProvider } from "@test/mocks";
import { UploadInstagramMediaUseCase } from "./upload-instagram-media.use-case";

function setup() {
  const context = makeInstagramContext();
  const storage = mockStorageProvider();
  storage.upload.mockResolvedValue({ url: "u", key: "k" });
  const sut = new UploadInstagramMediaUseCase(context.instagram, storage);
  return { ...context, storage, sut };
}

const file = (size: number, contentType = "image/jpeg") => ({
  body: Readable.from([Buffer.alloc(size, 1)]),
  contentType,
  sizeBytes: size,
});

describe("UploadInstagramMediaUseCase", () => {
  it("keeps an image under a key of the device", async () => {
    const { sut, storage } = setup();
    const out = await sut.execute(
      "account-1",
      "device-1",
      file(10, "image/png; x=1"),
    );
    expect(out).toMatchObject({ mimeType: "image/png", sizeBytes: 10 });
    expect(out.mediaId).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(storage.upload).toHaveBeenCalledWith(
      expect.any(Buffer),
      `instagram/device-1/${out.mediaId}`,
      "image/png",
    );
  });

  it.each([
    ["a video", file(10, "video/mp4"), ErrorCodes.FILE_INVALID_TYPE],
    ["an empty file", file(0), ErrorCodes.FILE_REQUIRED],
    [
      "more than 8 MB",
      { ...file(1), sizeBytes: 8 * 1024 * 1024 + 1 },
      ErrorCodes.MEDIA_TOO_LARGE,
    ],
  ])("refuses %s", async (_name, input, code) => {
    const { sut, storage } = setup();
    await expect(
      sut.execute("account-1", "device-1", input),
    ).rejects.toMatchObject({ code });
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("refuses a body that is not the announced size", async () => {
    const { sut } = setup();
    await expect(
      sut.execute("account-1", "device-1", { ...file(10), sizeBytes: 20 }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("says so when there is no storage", async () => {
    const { sut, storage } = setup();
    storage.checkHealth.mockResolvedValue({
      configured: false,
      reachable: false,
    });
    await expect(
      sut.execute("account-1", "device-1", file(10)),
    ).rejects.toMatchObject({
      code: ErrorCodes.FILE_UPLOAD_FAILED,
    });
  });
});
