import { Readable } from "node:stream";
import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import {
  DEVICE,
  makeCredentials,
} from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { FetchInstagramAvatarUseCase } from "./fetch-instagram-avatar.use-case";

const PICTURE = "https://scontent.cdninstagram.com/p.jpg";

function setup() {
  const context = makeInstagramContext();
  context.graph.profile.mockResolvedValue({
    name: "Ana",
    username: "ana",
    pictureUrl: PICTURE,
  });
  const sut = new FetchInstagramAvatarUseCase(
    context.accounts,
    context.instagram,
    context.graph,
  );
  return { ...context, sut };
}

describe("FetchInstagramAvatarUseCase", () => {
  it("reads the person's photo from Meta's profile, then downloads it", async () => {
    const { sut, graph } = setup();
    const file = { body: Readable.from(["x"]), mimeType: "image/jpeg" };
    graph.download.mockResolvedValue(file);
    expect(await sut.execute(DEVICE, "998877")).toBe(file);
    expect(graph.profile).toHaveBeenCalledWith(
      expect.objectContaining({ token: "ig-token" }),
      "998877",
    );
    expect(graph.download).toHaveBeenCalledWith(PICTURE);
  });

  it("has nothing to show without a person or a photo", async () => {
    const noPerson = setup();
    expect(await noPerson.sut.execute(DEVICE, null)).toBeNull();
    expect(noPerson.accounts.findCredentialsInternal).not.toHaveBeenCalled();

    const noPhoto = setup();
    noPhoto.graph.profile.mockResolvedValue({
      name: "Ana",
      username: "ana",
      pictureUrl: null,
    });
    expect(await noPhoto.sut.execute(DEVICE, "998877")).toBeNull();
    expect(noPhoto.graph.download).not.toHaveBeenCalled();
  });

  it.each([
    ["refuses the person", () => new InstagramApiError(100, null, null)],
    ["cannot reach the person", () => new InstagramApiError(551, null, null)],
  ])("Meta that %s is no photo", async (_, error) => {
    const { sut, graph } = setup();
    graph.profile.mockRejectedValue(error());
    expect(await sut.execute(DEVICE, "998877")).toBeNull();
  });

  it.each([
    ["expired (4xx)", () => new InstagramApiError(null, null, "HTTP 403")],
    [
      "too large",
      () =>
        new BadRequestError("too large", undefined, ErrorCodes.MEDIA_TOO_LARGE),
    ],
  ])("a file the CDN has %s is no photo", async (_, error) => {
    const { sut, graph } = setup();
    graph.download.mockRejectedValue(error());
    expect(await sut.execute(DEVICE, "998877")).toBeNull();
  });

  it.each([
    ["a limit", () => new InstagramApiError(4, null, null)],
    ["Meta down", () => new InstagramApiError(2, null, null)],
    ["no answer", () => new InstagramUnreachableError(false)],
  ])(
    "%s is raised, so the queue tries again and the photo stays",
    async (_, error) => {
      const { sut, graph, accounts } = setup();
      const thrown = error();
      graph.profile.mockRejectedValue(thrown);
      await expect(sut.execute(DEVICE, "998877")).rejects.toBe(thrown);
      expect(accounts.setStatusInternal).not.toHaveBeenCalled();
    },
  );

  it("a bad token, or none, is raised and marks the device", async () => {
    const bad = setup();
    bad.graph.profile.mockRejectedValue(new InstagramApiError(190, null, null));
    await expect(bad.sut.execute(DEVICE, "998877")).rejects.toMatchObject({
      reason: "auth_invalid",
    });
    expect(bad.accounts.setStatusInternal).toHaveBeenCalledWith(
      DEVICE,
      expect.any(String),
      "auth_invalid",
    );

    const sealed = setup();
    sealed.accounts.findCredentialsInternal.mockResolvedValue(
      makeCredentials({ token: null }),
    );
    await expect(sealed.sut.execute(DEVICE, "998877")).rejects.toMatchObject({
      reason: "auth_invalid",
    });
    expect(sealed.graph.profile).not.toHaveBeenCalled();
  });

  it("a CDN that does not answer is raised", async () => {
    const { sut, graph } = setup();
    graph.download.mockRejectedValue(new InstagramUnreachableError(true));
    await expect(sut.execute(DEVICE, "998877")).rejects.toBeInstanceOf(
      InstagramUnreachableError,
    );
  });
});
