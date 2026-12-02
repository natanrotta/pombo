import { Readable } from "node:stream";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { DEVICE } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { MemoCache } from "@shared/util/memo-cache";
import {
  POST_PICTURES,
  PreviewInstagramPostUseCase,
} from "./preview-instagram-post.use-case";

function setup() {
  const context = makeInstagramContext();
  const sut = new PreviewInstagramPostUseCase(
    context.instagram,
    context.graph,
    new MemoCache<string | null>(POST_PICTURES),
  );
  return { ...context, sut };
}

const refused = () => new InstagramApiError(100, 33, "Unsupported get request");

describe("PreviewInstagramPostUseCase", () => {
  it("streams the picture of a post of the account", async () => {
    const { sut, graph } = setup();
    const body = Readable.from(["x"]);
    graph.download.mockResolvedValue({ body, mimeType: "image/jpeg" });
    const file = await sut.execute("account-1", DEVICE, "1790000");
    expect(file).toEqual({ body, fileName: null, mimeType: "image/jpeg" });
    expect(graph.download).toHaveBeenCalledWith(
      "https://scontent.cdninstagram.com/p.jpg",
    );
  });

  it("a video shows its thumbnail", async () => {
    const { sut, graph } = setup();
    graph.media.mockResolvedValue({
      mediaType: "VIDEO",
      mediaUrl: "https://scontent.cdninstagram.com/v.mp4",
      thumbnailUrl: "https://scontent.cdninstagram.com/t.jpg",
    });
    graph.download.mockResolvedValue({
      body: Readable.from(["x"]),
      mimeType: "image/jpeg",
    });
    await sut.execute("account-1", DEVICE, "1790000");
    expect(graph.download).toHaveBeenCalledWith(
      "https://scontent.cdninstagram.com/t.jpg",
    );
  });

  it("a post of somebody else's is read as a mention of the account", async () => {
    const { sut, graph } = setup();
    graph.media.mockRejectedValue(refused());
    graph.mentionedMedia.mockResolvedValue({
      mediaType: "IMAGE",
      mediaUrl: "https://scontent.cdninstagram.com/m.jpg",
      thumbnailUrl: null,
    });
    graph.download.mockResolvedValue({
      body: Readable.from(["x"]),
      mimeType: "image/jpeg",
    });
    await sut.execute("account-1", DEVICE, "1790000");
    expect(graph.download).toHaveBeenCalledWith(
      "https://scontent.cdninstagram.com/m.jpg",
    );
  });

  it("what Meta does not show, or is not a picture, is unavailable, and the device stays as it is", async () => {
    const { sut, graph, accounts } = setup();
    graph.media.mockRejectedValue(refused());
    graph.mentionedMedia.mockRejectedValue(refused());
    await expect(
      sut.execute("account-1", DEVICE, "1790000"),
    ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_UNAVAILABLE });
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();

    graph.media.mockResolvedValue({
      mediaType: "IMAGE",
      mediaUrl: "https://scontent.cdninstagram.com/p.jpg",
      thumbnailUrl: null,
    });
    const body = Readable.from(["x"]);
    graph.download.mockResolvedValue({ body, mimeType: "text/html" });
    await expect(
      sut.execute("account-1", DEVICE, "1790002"),
    ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_UNAVAILABLE });
    expect(body.destroyed).toBe(true);
  });

  it("asks Meta once per post and device for a few minutes, also when asked at once", async () => {
    const { sut, graph } = setup();
    graph.download.mockImplementation(() =>
      Promise.resolve({ body: Readable.from(["x"]), mimeType: "image/jpeg" }),
    );
    await Promise.all([
      sut.execute("account-1", DEVICE, "1790000"),
      sut.execute("account-1", DEVICE, "1790000"),
    ]);
    await sut.execute("account-1", DEVICE, "1790000");
    expect(graph.media).toHaveBeenCalledTimes(1);
    expect(graph.download).toHaveBeenCalledTimes(3);

    // What Meta does not show is remembered too.
    graph.media.mockRejectedValue(refused());
    graph.mentionedMedia.mockRejectedValue(refused());
    for (let tries = 0; tries < 2; tries++) {
      await expect(
        sut.execute("account-1", DEVICE, "1790001"),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_UNAVAILABLE });
    }
    expect(graph.mentionedMedia).toHaveBeenCalledTimes(1);
  });

  it("a device of another account does not exist", async () => {
    const { sut, accounts } = setup();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(
      sut.execute("account-2", DEVICE, "1790000"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });
});
