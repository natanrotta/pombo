import "reflect-metadata";
import { PassThrough, Readable } from "node:stream";
import { mockStorageProvider } from "@test/mocks";
import { mockMediaUploadsRepository } from "@modules/conversations/test/mock-media-uploads.repository";
import {
  BadRequestError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { UploadMediaUseCase } from "./upload-media.use-case";

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(992, 7),
]);
const NOW = new Date("2026-12-02T10:00:00.000Z");

const body = (...chunks: Buffer[]): Readable => Readable.from(chunks);

/** Reads the stream as S3 would, so a wrong size fails the upload. */
const consume = async (stream: Readable): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
};

describe("UploadMediaUseCase", () => {
  let uploads: ReturnType<typeof mockMediaUploadsRepository>;
  let storage: ReturnType<typeof mockStorageProvider>;
  let sut: UploadMediaUseCase;
  let stored: Buffer | null;

  beforeEach(() => {
    uploads = mockMediaUploadsRepository();
    storage = mockStorageProvider();
    stored = null;
    storage.uploadStream.mockImplementation(async (stream: Readable) => {
      stored = await consume(stream);
    });
    storage.delete.mockResolvedValue(undefined);
    sut = new UploadMediaUseCase(uploads as never, storage as never);
  });

  const upload = (
    overrides: Partial<Parameters<UploadMediaUseCase["execute"]>[1]> = {},
  ) =>
    sut.execute(
      "acc-1",
      {
        body: body(PNG.subarray(0, 100), PNG.subarray(100)),
        contentType: "image/png",
        fileName: "photo.png",
        sizeBytes: PNG.length,
        ...overrides,
      },
      NOW,
    );

  it("stores the file under the account, with our id, and saves its row", async () => {
    const result = await upload();

    expect(result).toEqual({
      id: expect.any(String),
      kind: "image",
      mimeType: "image/png",
      sizeBytes: PNG.length,
      fileName: "photo.png",
      usableUntil: "2026-12-03T10:00:00.000Z",
    });
    expect(storage.uploadStream).toHaveBeenCalledWith(
      expect.any(Readable),
      `uploads/acc-1/${result.id}`,
      "image/png",
      PNG.length,
    );
    expect(stored?.equals(PNG)).toBe(true);
    expect(uploads.create).toHaveBeenCalledWith(
      {
        id: result.id,
        accountId: "acc-1",
        storageKey: `uploads/acc-1/${result.id}`,
        mimeType: "image/png",
        sizeBytes: PNG.length,
        fileName: "photo.png",
      },
      NOW,
    );
  });

  it("takes the type without its parameters", async () => {
    const result = await upload({ contentType: "IMAGE/PNG; charset=x" });

    expect(result.mimeType).toBe("image/png");
  });

  it("refuses a type no channel sends", async () => {
    await expect(
      upload({ contentType: "image/svg+xml" }),
    ).rejects.toMatchObject({
      code: "FILE_INVALID_TYPE",
    });
    expect(storage.uploadStream).not.toHaveBeenCalled();
  });

  it("refuses a file whose bytes are of another type", async () => {
    await expect(
      upload({ body: body(Buffer.from("%PDF-1.7 ...")), sizeBytes: 12 }),
    ).rejects.toMatchObject({ code: "FILE_INVALID_TYPE" });
    expect(storage.uploadStream).not.toHaveBeenCalled();
  });

  it("refuses an unknown or too large size before reading", async () => {
    await expect(upload({ sizeBytes: 0 })).rejects.toMatchObject({
      code: "FILE_REQUIRED",
    });
    await expect(
      upload({ sizeBytes: 101 * 1024 * 1024 }),
    ).rejects.toMatchObject({ code: "MEDIA_TOO_LARGE" });
    expect(storage.uploadStream).not.toHaveBeenCalled();
  });

  it("refuses a body longer or shorter than announced", async () => {
    await expect(upload({ sizeBytes: PNG.length - 1 })).rejects.toBeInstanceOf(
      BadRequestError,
    );
    await expect(upload({ sizeBytes: PNG.length + 1 })).rejects.toMatchObject({
      code: "FILE_REQUIRED",
    });
    expect(uploads.create).not.toHaveBeenCalled();
  });

  it("answers 503 without a storage", async () => {
    storage.isConfigured.mockReturnValue(false);

    await expect(upload()).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it("deletes the file when its row cannot be saved", async () => {
    uploads.create.mockRejectedValueOnce(new Error("db down"));

    await expect(upload()).rejects.toThrow("db down");
    expect(storage.delete).toHaveBeenCalledWith(
      expect.stringMatching(/^uploads\/acc-1\//),
    );
  });

  it("lets an account upload only three at once", async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    storage.uploadStream.mockImplementation(async (stream: Readable) => {
      await consume(stream);
      await hold;
    });

    const running = [upload(), upload(), upload()];
    await new Promise((resolve) => setImmediate(resolve));
    await expect(upload()).rejects.toBeInstanceOf(TooManyRequestsError);
    release();
    await Promise.all(running);
  });

  describe("the day's quota of the account", () => {
    it("counts the uploads of the last 24 hours", async () => {
      await upload();
      expect(uploads.usage).toHaveBeenCalledWith(
        "acc-1",
        new Date("2026-12-01T10:00:00.000Z"),
      );
    });

    it.each([
      [{ count: 1000, bytes: 0 }],
      [{ count: 1, bytes: 10 * 1024 * 1024 * 1024 - 100 }],
    ])("refuses past it, before reading: %j", async (used) => {
      uploads.usage.mockResolvedValue(used);
      await expect(upload()).rejects.toMatchObject({
        statusCode: 429,
        code: ErrorCodes.UPLOAD_QUOTA_EXCEEDED,
      });
      expect(storage.uploadStream).not.toHaveBeenCalled();
    });
  });

  describe("a client that keeps the upload waiting", () => {
    beforeEach(() => {
      vi.useFakeTimers({
        toFake: [
          "Date",
          "setTimeout",
          "clearTimeout",
          "setInterval",
          "clearInterval",
        ],
      });
    });
    afterEach(() => vi.useRealTimers());

    /** The head of the file, then whatever the test sends. */
    const slowBody = (): PassThrough => {
      const stream = new PassThrough();
      stream.write(PNG.subarray(0, 600));
      return stream;
    };

    it("is cut when the bytes stop arriving", async () => {
      const stream = slowBody();
      const result = upload({ body: stream }).catch((error: unknown) => error);

      await vi.advanceTimersByTimeAsync(16_000);

      expect(await result).toMatchObject({
        statusCode: 400,
        code: ErrorCodes.UPLOAD_TOO_SLOW,
      });
      expect(stream.destroyed).toBe(true);
      expect(uploads.create).not.toHaveBeenCalled();
    });

    it("is cut when it drips the bytes", async () => {
      const stream = slowBody();
      const drip = setInterval(() => stream.write(Buffer.alloc(1, 7)), 2000);
      const result = upload({ body: stream }).catch((error: unknown) => error);

      await vi.advanceTimersByTimeAsync(20_000);
      expect(stream.destroyed).toBe(false);
      await vi.advanceTimersByTimeAsync(15_000);
      clearInterval(drip);

      expect(await result).toMatchObject({ code: ErrorCodes.UPLOAD_TOO_SLOW });
    });

    it("never counts the time the storage takes", async () => {
      storage.uploadStream.mockImplementation(async (stream: Readable) => {
        await new Promise((resolve) => setTimeout(resolve, 60_000));
        stored = await consume(stream);
      });
      const result = upload();

      await vi.advanceTimersByTimeAsync(61_000);

      await expect(result).resolves.toMatchObject({ sizeBytes: PNG.length });
      expect(stored?.equals(PNG)).toBe(true);
    });
  });
});
