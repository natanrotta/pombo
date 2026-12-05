import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { OFFICIAL_MEDIA } from "@pingo/shared-types";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { officialMediaRef } from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { fakeContentCipher } from "@test/mocks";
import {
  type UploadOfficialMediaInput,
  UploadOfficialMediaUseCase,
} from "./upload-official-media.use-case";

const sign = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

function setup() {
  const context = makeOfficialContext();
  const body = Readable.from([Buffer.from("x")]);
  const sut = new UploadOfficialMediaUseCase(context.official, context.meta, {
    ...fakeContentCipher(),
    fingerprint: sign,
  });
  const execute = (input: Partial<UploadOfficialMediaInput> = {}) =>
    sut.execute("account-1", "device-1", {
      body,
      contentType: "image/png",
      fileName: "a.png",
      sizeBytes: 1,
      ...input,
    });
  return { ...context, body, execute, sut };
}

describe("UploadOfficialMediaUseCase", () => {
  it("hands over the stream itself, without reading it", async () => {
    const { execute, meta, body } = setup();
    await expect(
      execute({ contentType: "Audio/OGG; codecs=opus", fileName: "a.ogg" }),
    ).resolves.toEqual({
      mediaId: officialMediaRef(sign, "device-1", "900"),
      type: "audio",
      mimeType: "audio/ogg",
      fileName: "a.ogg",
      sizeBytes: 1,
    });
    expect(meta.callsTo("uploadMedia")).toEqual([
      [
        "meta-token",
        "200",
        { body, mimeType: "audio/ogg", fileName: "a.ogg", sizeBytes: 1 },
      ],
    ]);
    expect(meta.callsTo("uploadMedia")[0]![2].body).toBe(body);
    expect(body.readableDidRead).toBe(false);
  });

  it("answers with Meta's id signed for the device that uploaded it", async () => {
    const { execute, sut, body } = setup();
    const { mediaId } = await execute();
    const other = await sut.execute("account-1", "device-2", {
      body,
      contentType: "image/png",
      fileName: "a.png",
      sizeBytes: 1,
    });
    expect(mediaId).toMatch(/^900\.[0-9a-f]{64}$/);
    expect(other.mediaId).toMatch(/^900\.[0-9a-f]{64}$/);
    expect(other.mediaId).not.toBe(mediaId);
  });

  it("one account has 3 at once, and a failed one frees its place", async () => {
    const { execute, sut, meta, body } = setup();
    const ends: { resolve: () => void; reject: (error: Error) => void }[] = [];
    vi.spyOn(meta, "uploadMedia").mockImplementation(
      () =>
        new Promise<string>((resolve, reject) =>
          ends.push({ resolve: () => resolve("900"), reject }),
        ),
    );
    const uploads = [execute(), execute(), execute()];
    await vi.waitFor(() => expect(ends).toHaveLength(3));

    await expect(execute()).rejects.toMatchObject({ statusCode: 429 });
    const other = sut.execute("account-2", "device-1", {
      body,
      contentType: "image/png",
      fileName: "a.png",
      sizeBytes: 1,
    });
    await vi.waitFor(() => expect(ends).toHaveLength(4));

    ends[0]!.reject(new Error("stopped"));
    await expect(uploads[0]).rejects.toThrow("stopped");
    const next = execute();
    await vi.waitFor(() => expect(ends).toHaveLength(5));
    for (const end of ends) end.resolve();
    await Promise.all([uploads[1], uploads[2], other, next]);
  });

  it.each(["", "text/html", "video/mp4", "application/octet-stream"])(
    "refuses the type %j",
    async (contentType) => {
      const { execute, meta } = setup();
      await expect(execute({ contentType })).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCodes.FILE_INVALID_TYPE,
      });
      expect(meta.calls).toEqual([]);
    },
  );

  it.each([
    ["image/jpeg", OFFICIAL_MEDIA.image.maxBytes],
    ["audio/mpeg", OFFICIAL_MEDIA.audio.maxBytes],
    ["application/pdf", OFFICIAL_MEDIA.document.maxBytes],
  ])("%s can have up to %i bytes", async (contentType, sizeBytes) => {
    const { execute, meta } = setup();
    await expect(execute({ contentType, sizeBytes })).resolves.toMatchObject({
      sizeBytes,
    });
    await expect(
      execute({ contentType, sizeBytes: sizeBytes + 1 }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCodes.MEDIA_TOO_LARGE,
    });
    expect(meta.calls).toHaveLength(1);
  });

  it.each([0, -1, NaN, 1.5, Infinity])(
    "refuses a size that is not known: %s",
    async (sizeBytes) => {
      const { execute, meta } = setup();
      await expect(execute({ sizeBytes })).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCodes.FILE_REQUIRED,
      });
      expect(meta.calls).toEqual([]);
    },
  );

  it("does not upload to another account's device", async () => {
    const { execute, accounts, meta } = setup();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(execute()).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(meta.calls).toEqual([]);
  });

  it("says why Meta refused it", async () => {
    const { execute, meta } = setup();
    meta.answer("uploadMedia", new MetaApiError(131053, null));
    await expect(execute()).rejects.toMatchObject({
      reason: "media_upload_failed",
    });
  });
});
