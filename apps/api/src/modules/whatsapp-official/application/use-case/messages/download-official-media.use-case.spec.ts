import { Readable } from "node:stream";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { mockOfficialInboxRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { DownloadOfficialMediaUseCase } from "./download-official-media.use-case";

const gone = { statusCode: 410, code: ErrorCodes.MEDIA_UNAVAILABLE };

function setup({
  hasMedia = true,
  fileName = "nota.pdf" as string | null,
} = {}) {
  const context = makeOfficialContext();
  const conversations = new InMemoryConversationsRepository();
  const inbox = mockOfficialInboxRepository();
  conversations.addMessage({
    id: "message-1",
    deviceId: "device-1",
    chatJid: null,
    hasMedia,
    type: "document",
    content:
      fileName === null
        ? null
        : { media: { fileName, mimeType: "application/pdf" } },
  });
  inbox.findRaw.mockResolvedValue({
    type: "document",
    document: { id: "900" },
  });
  const sut = new DownloadOfficialMediaUseCase(
    context.official,
    conversations,
    inbox,
    context.meta,
  );
  const execute = (deviceId = "device-1", messageId = "message-1") =>
    sut.execute("account-1", deviceId, messageId);
  return { ...context, inbox, execute };
}

describe("DownloadOfficialMediaUseCase", () => {
  it("passes on what Meta has, with its name and type", async () => {
    const { execute, inbox, meta } = setup();
    const body = Readable.from([Buffer.from("x")]);
    meta.answer("downloadMedia", { body, mimeType: "text/html" });

    const media = await execute();
    expect(media).toEqual({
      body,
      fileName: "nota.pdf",
      mimeType: "application/pdf",
    });
    expect(media.body).toBe(body);
    expect(inbox.findRaw).toHaveBeenCalledWith("device-1", "message-1");
    expect(meta.callsTo("downloadMedia")).toEqual([
      ["meta-token", "200", "900"],
    ]);
  });

  it("the name may not be known", async () => {
    await expect(setup({ fileName: null }).execute()).resolves.toMatchObject({
      fileName: null,
    });
  });

  it("a message without a file has nothing to download", async () => {
    const { execute, inbox, meta } = setup({ hasMedia: false });
    await expect(execute()).rejects.toMatchObject(gone);
    expect(inbox.findRaw).not.toHaveBeenCalled();
    expect(meta.calls).toEqual([]);
  });

  it.each([
    [
      "was sent from a URL",
      { type: "document", document: { link: "https://x.test/a.pdf" } },
    ],
    ["cannot be opened any more", null],
  ])("nor one that %s", async (_name, raw) => {
    const { execute, inbox, meta } = setup();
    inbox.findRaw.mockResolvedValue(raw);
    await expect(execute()).rejects.toMatchObject(gone);
    expect(meta.calls).toEqual([]);
  });

  it.each([
    ["an id that expired", 100],
    ["a file that is not there", null],
  ])("Meta does not have %s any more", async (_name, code) => {
    const { execute, meta } = setup();
    meta.answer("downloadMedia", new MetaApiError(code, "HTTP 404"));
    await expect(execute()).rejects.toMatchObject(gone);
  });

  it.each([new MetaApiError(190, null), new MetaUnreachableError(true)])(
    "any other error does not mean that the file is gone: %s",
    async (error) => {
      const { execute, meta } = setup();
      meta.answer("downloadMedia", error);
      await expect(execute()).rejects.toBe(error);
    },
  );

  it("does not see another account's device", async () => {
    const { execute, accounts, inbox } = setup();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(execute()).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(inbox.findRaw).not.toHaveBeenCalled();
  });

  it("does not see the message of another device", async () => {
    const { execute, inbox } = setup();
    await expect(execute("device-2")).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.MESSAGE_NOT_FOUND,
    });
    await expect(execute("device-1", "message-2")).rejects.toMatchObject({
      code: ErrorCodes.MESSAGE_NOT_FOUND,
    });
    expect(inbox.findRaw).not.toHaveBeenCalled();
  });
});
