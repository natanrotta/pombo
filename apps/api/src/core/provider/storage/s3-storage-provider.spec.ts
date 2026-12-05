import "reflect-metadata";
import { Readable } from "node:stream";

const { mockSend, mockGetSignedUrl } = vi.hoisted(() => ({
  mockSend: vi.fn(),
  mockGetSignedUrl: vi.fn(),
}));

vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: vi.fn(() => ({ send: mockSend })),
  PutObjectCommand: vi.fn((input: any) => ({
    __type: "PutObjectCommand",
    ...input,
  })),
  DeleteObjectCommand: vi.fn((input: any) => ({
    __type: "DeleteObjectCommand",
    ...input,
  })),
  GetObjectCommand: vi.fn((input: any) => ({
    __type: "GetObjectCommand",
    ...input,
  })),
  HeadBucketCommand: vi.fn((input: any) => ({
    __type: "HeadBucketCommand",
    ...input,
  })),
  CopyObjectCommand: vi.fn((input: any) => ({
    __type: "CopyObjectCommand",
    ...input,
  })),
  HeadObjectCommand: vi.fn((input: any) => ({
    __type: "HeadObjectCommand",
    ...input,
  })),
  ListObjectsV2Command: vi.fn((input: any) => ({
    __type: "ListObjectsV2Command",
    ...input,
  })),
  DeleteObjectsCommand: vi.fn((input: any) => ({
    __type: "DeleteObjectsCommand",
    ...input,
  })),
}));

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: mockGetSignedUrl,
}));

vi.mock("@core/http/logger", () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("../../config", () => ({
  env: {
    AWS_S3_BUCKET: "test-bucket",
    AWS_REGION: "us-east-1",
    AWS_ACCESS_KEY_ID: "test-key",
    AWS_SECRET_ACCESS_KEY: "test-secret",
  },
}));

import { S3StorageProvider } from "./s3-storage-provider";
import { InternalError } from "@shared/error";
import { env } from "../../config";
import { logger } from "@core/http/logger";

const mutableEnv = env as unknown as {
  AWS_S3_BUCKET: string;
  AWS_ACCESS_KEY_ID: string;
  AWS_SECRET_ACCESS_KEY: string;
};

describe("S3StorageProvider", () => {
  let sut: S3StorageProvider;

  beforeEach(() => {
    vi.clearAllMocks();
    mutableEnv.AWS_S3_BUCKET = "test-bucket";
    mutableEnv.AWS_ACCESS_KEY_ID = "test-key";
    mutableEnv.AWS_SECRET_ACCESS_KEY = "test-secret";
    sut = new S3StorageProvider();
  });

  describe("upload", () => {
    it("should send PutObjectCommand and return URL + key", async () => {
      mockSend.mockResolvedValue({});

      const result = await sut.upload(
        Buffer.from("data"),
        "uploads/file.jpg",
        "image/jpeg",
      );

      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          Bucket: "test-bucket",
          Key: "uploads/file.jpg",
          ContentType: "image/jpeg",
        }),
      );
      expect(result).toEqual({
        url: "https://test-bucket.s3.amazonaws.com/uploads/file.jpg",
        key: "uploads/file.jpg",
      });
    });

    it("should throw InternalError on S3 failure", async () => {
      mockSend.mockRejectedValue(new Error("S3 error"));

      await expect(
        sut.upload(Buffer.from("data"), "key", "image/png"),
      ).rejects.toThrow(InternalError);
    });
  });

  describe("uploadStream", () => {
    it("sends the stream with its length, without buffering it", async () => {
      mockSend.mockResolvedValueOnce({});
      const body = Readable.from([Buffer.from("abc")]);

      await sut.uploadStream(body, "uploads/a/b", "image/png", 3);

      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          __type: "PutObjectCommand",
          Bucket: "test-bucket",
          Key: "uploads/a/b",
          Body: body,
          ContentType: "image/png",
          ContentLength: 3,
        }),
      );
    });

    it("throws InternalError on S3 failure", async () => {
      mockSend.mockRejectedValueOnce(new Error("S3 down"));

      await expect(
        sut.uploadStream(Readable.from([]), "k", "image/png", 1),
      ).rejects.toThrow(InternalError);
    });
  });

  describe("copy", () => {
    it("copies inside the bucket, with the source key encoded", async () => {
      mockSend.mockResolvedValueOnce({});

      await sut.copy("uploads/acc/a b+c", "media/acc/dev/m1");

      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          __type: "CopyObjectCommand",
          Bucket: "test-bucket",
          CopySource: "test-bucket/uploads/acc/a%20b%2Bc",
          Key: "media/acc/dev/m1",
        }),
      );
    });

    it("throws InternalError on S3 failure", async () => {
      mockSend.mockRejectedValueOnce(new Error("S3 down"));

      await expect(sut.copy("a", "b")).rejects.toThrow(InternalError);
    });
  });

  describe("delete", () => {
    it("should send DeleteObjectCommand", async () => {
      mockSend.mockResolvedValue({});

      await sut.delete("uploads/file.jpg");

      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          Bucket: "test-bucket",
          Key: "uploads/file.jpg",
        }),
      );
    });

    it("should throw InternalError on S3 failure", async () => {
      mockSend.mockRejectedValue(new Error("S3 error"));

      await expect(sut.delete("key")).rejects.toThrow(InternalError);
    });
  });

  describe("stat", () => {
    it("says the type, the size and the date of a file", async () => {
      const modifiedAt = new Date("2026-12-01T10:00:00Z");
      mockSend.mockResolvedValueOnce({
        ContentType: "image/png",
        ContentLength: 42,
        LastModified: modifiedAt,
      });

      await expect(sut.stat("uploads/acc/u1")).resolves.toEqual({
        mimeType: "image/png",
        sizeBytes: 42,
        modifiedAt,
      });
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          __type: "HeadObjectCommand",
          Bucket: "test-bucket",
          Key: "uploads/acc/u1",
        }),
      );
    });

    it("answers null for a file that is not there", async () => {
      mockSend.mockRejectedValueOnce({ $metadata: { httpStatusCode: 404 } });

      await expect(sut.stat("uploads/acc/none")).resolves.toBeNull();
    });

    it("throws InternalError on any other failure", async () => {
      mockSend.mockRejectedValueOnce(new Error("S3 down"));

      await expect(sut.stat("k")).rejects.toThrow(InternalError);
    });
  });

  describe("deletePrefix", () => {
    it("deletes every page of a folder", async () => {
      mockSend
        .mockResolvedValueOnce({ Contents: [{ Key: "media/a/d/1" }] })
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({ Contents: [{ Key: "media/a/d/2" }] })
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({ Contents: [] });

      await expect(sut.deletePrefix("media/a/d/")).resolves.toBe(2);
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          __type: "ListObjectsV2Command",
          Prefix: "media/a/d/",
        }),
      );
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          __type: "DeleteObjectsCommand",
          Delete: { Objects: [{ Key: "media/a/d/1" }], Quiet: true },
        }),
      );
    });

    it("refuses what is not a folder", async () => {
      await expect(sut.deletePrefix("media/a/d")).rejects.toThrow(
        InternalError,
      );
      await expect(sut.deletePrefix("/")).rejects.toThrow(InternalError);
      expect(mockSend).not.toHaveBeenCalled();
    });

    it("stops when a file cannot be deleted", async () => {
      mockSend
        .mockResolvedValueOnce({ Contents: [{ Key: "media/a/d/1" }] })
        .mockResolvedValueOnce({ Errors: [{ Key: "media/a/d/1" }] });

      await expect(sut.deletePrefix("media/a/d/")).rejects.toThrow(
        InternalError,
      );
    });
  });

  describe("getSignedUrl", () => {
    it("should call the presigner and return signed URL", async () => {
      mockGetSignedUrl.mockResolvedValue("https://signed-url.com/file");

      const url = await sut.getSignedUrl("uploads/file.jpg");

      expect(url).toBe("https://signed-url.com/file");
      expect(mockGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          Bucket: "test-bucket",
          Key: "uploads/file.jpg",
        }),
        { expiresIn: 3600 },
      );
    });

    it("makes a download of an untrusted type, with its name", async () => {
      mockGetSignedUrl.mockResolvedValue("https://signed-url.com/file");

      await sut.getSignedUrl("key", 300, {
        disposition: "attachment",
        fileName: "orçamento 1.pdf",
        contentType: "application/octet-stream",
      });

      expect(mockGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          ResponseContentDisposition:
            "attachment; filename*=UTF-8''or%C3%A7amento%201.pdf",
          ResponseContentType: "application/octet-stream",
        }),
        { expiresIn: 300 },
      );
    });

    it("knows when it has a bucket and credentials", () => {
      expect(sut.isConfigured()).toBe(true);
    });

    it("should accept custom expiry", async () => {
      mockGetSignedUrl.mockResolvedValue("https://signed-url.com/file");

      await sut.getSignedUrl("key", 600);

      expect(mockGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        {
          expiresIn: 600,
        },
      );
    });
  });

  describe("getPresignedPutUrl", () => {
    it("signs a PutObjectCommand with the requested mime type", async () => {
      mockGetSignedUrl.mockResolvedValue("https://signed-url.com/put");

      const url = await sut.getPresignedPutUrl(
        "imports/acc-1/job-1.csv",
        "text/csv",
        900,
      );

      expect(url).toBe("https://signed-url.com/put");
      expect(mockGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          __type: "PutObjectCommand",
          Bucket: "test-bucket",
          Key: "imports/acc-1/job-1.csv",
          ContentType: "text/csv",
        }),
        { expiresIn: 900 },
      );
    });
  });

  describe("checkHealth", () => {
    it("returns configured+reachable when HeadBucket succeeds", async () => {
      mockSend.mockResolvedValue({});

      const result = await sut.checkHealth();

      expect(result).toEqual({ configured: true, reachable: true });
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          __type: "HeadBucketCommand",
          Bucket: "test-bucket",
        }),
        expect.objectContaining({ abortSignal: expect.anything() }),
      );
    });

    it("returns configured+unreachable (never throws) when HeadBucket fails", async () => {
      mockSend.mockRejectedValue(new Error("timeout"));

      const result = await sut.checkHealth();

      expect(result).toEqual({ configured: true, reachable: false });
      expect(logger.warn).toHaveBeenCalled();
    });

    it("returns not configured (no probe) when the bucket is unset", async () => {
      mutableEnv.AWS_S3_BUCKET = "";
      const result = await new S3StorageProvider().checkHealth();

      expect(result).toEqual({ configured: false, reachable: false });
      expect(mockSend).not.toHaveBeenCalled();
    });
  });

  describe("getDownloadStream", () => {
    it("returns the S3 response body as a readable stream", async () => {
      const fakeStream = { on: vi.fn(), pipe: vi.fn() };
      mockSend.mockResolvedValue({ Body: fakeStream });

      const result = await sut.getDownloadStream("imports/acc-1/job-1.csv");

      expect(result).toBe(fakeStream);
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          Bucket: "test-bucket",
          Key: "imports/acc-1/job-1.csv",
        }),
      );
    });

    it("throws InternalError when the body is missing", async () => {
      mockSend.mockResolvedValue({ Body: undefined });

      await expect(sut.getDownloadStream("k")).rejects.toThrow(InternalError);
    });

    it("throws InternalError on S3 failure", async () => {
      mockSend.mockRejectedValue(new Error("S3 error"));

      await expect(sut.getDownloadStream("k")).rejects.toThrow(InternalError);
    });
  });
});
