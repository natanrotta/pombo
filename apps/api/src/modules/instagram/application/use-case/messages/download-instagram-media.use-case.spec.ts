import { Readable } from "node:stream";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { CHAT, DEVICE } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { mockInstagramInboxRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { DownloadInstagramMediaUseCase } from "./download-instagram-media.use-case";

function setup() {
  const context = makeInstagramContext();
  const conversations = new InMemoryConversationsRepository();
  const message = conversations.addMessage({
    deviceId: DEVICE,
    chatJid: null,
    chatId: CHAT,
    type: "image",
    hasMedia: true,
    content: { media: { fileName: "foto.jpg" } },
  });
  const inbox = mockInstagramInboxRepository();
  const sut = new DownloadInstagramMediaUseCase(
    context.instagram,
    conversations,
    inbox,
    context.graph,
  );
  return { ...context, inbox, message, sut };
}

describe("DownloadInstagramMediaUseCase", () => {
  it("streams the file from Meta's CDN", async () => {
    const { sut, inbox, graph, message } = setup();
    inbox.findMediaUrl.mockResolvedValue("https://cdn.fbsbx.com/a");
    const body = Readable.from(["x"]);
    graph.download.mockResolvedValue({ body, mimeType: "image/jpeg" });
    expect(await sut.execute("account-1", DEVICE, message.id)).toEqual({
      body,
      fileName: "foto.jpg",
      mimeType: "image/jpeg",
    });
    expect(graph.download).toHaveBeenCalledWith("https://cdn.fbsbx.com/a");
  });

  it("a file that is gone, or was never there, is unavailable", async () => {
    const { sut, inbox, graph, message } = setup();
    await expect(
      sut.execute("account-1", DEVICE, message.id),
    ).rejects.toMatchObject({
      code: ErrorCodes.MEDIA_UNAVAILABLE,
    });
    inbox.findMediaUrl.mockResolvedValue("https://cdn.fbsbx.com/a");
    graph.download.mockRejectedValue(
      new InstagramApiError(null, null, "HTTP 403"),
    );
    await expect(
      sut.execute("account-1", DEVICE, message.id),
    ).rejects.toMatchObject({
      code: ErrorCodes.MEDIA_UNAVAILABLE,
    });
  });

  it("a preview is only a picture", async () => {
    const { sut, inbox, graph, message } = setup();
    inbox.findMediaUrl.mockResolvedValue("https://lookaside.fbsbx.com/a");
    const body = Readable.from(["x"]);
    graph.download.mockResolvedValue({ body, mimeType: "video/mp4" });
    await expect(
      sut.execute("account-1", DEVICE, message.id, { preview: true }),
    ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_UNAVAILABLE });
    expect(body.destroyed).toBe(true);
  });

  it("an unknown message does not exist", async () => {
    await expect(
      setup().sut.execute("account-1", DEVICE, "nope"),
    ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
  });
});
