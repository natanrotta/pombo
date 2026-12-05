import { Readable } from "node:stream";
import { makeInstagramDevice } from "@modules/devices/test/device.factory";
import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { DEVICE } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { InstagramDeviceProfileSource } from "./instagram-device-profile.service";

const PICTURE = "https://scontent.cdninstagram.com/me.jpg";

function setup() {
  const context = makeInstagramContext();
  context.graph.ownProfile.mockResolvedValue({
    name: "Loja da Ana",
    username: "lojadaana",
    biography: "Doces",
    pictureUrl: PICTURE,
  });
  const sut = new InstagramDeviceProfileSource(
    context.accounts,
    context.instagram,
    context.graph,
  );
  return { ...context, sut, device: makeInstagramDevice({ id: DEVICE }) };
}

describe("InstagramDeviceProfileSource", () => {
  it("reads the account's own profile and downloads its photo", async () => {
    const { sut, graph, device } = setup();
    graph.download.mockResolvedValue({
      body: Readable.from([Buffer.from("jpeg")]),
      mimeType: "image/jpeg",
    });
    expect(await sut.fetchProfile(device)).toEqual({
      name: "Loja da Ana",
      about: "Doces",
      handle: "lojadaana",
      photo: { data: Buffer.from("jpeg"), mimeType: "image/jpeg" },
    });
    expect(graph.ownProfile).toHaveBeenCalledWith(
      expect.objectContaining({ token: "ig-token" }),
    );
    expect(graph.download).toHaveBeenCalledWith(PICTURE);
  });

  it("has no photo when Meta shows none or its CDN refuses it", async () => {
    const none = setup();
    none.graph.ownProfile.mockResolvedValue({
      name: null,
      username: "lojadaana",
      biography: null,
      pictureUrl: null,
    });
    expect((await none.sut.fetchProfile(none.device))?.photo).toBeNull();
    expect(none.graph.download).not.toHaveBeenCalled();

    const expired = setup();
    expired.graph.download.mockRejectedValue(
      new InstagramApiError(null, null, "HTTP 403"),
    );
    expect(await expired.sut.fetchProfile(expired.device)).toMatchObject({
      handle: "lojadaana",
      photo: null,
    });
  });

  it("raises what may pass, and the old profile stays", async () => {
    const down = setup();
    down.graph.download.mockRejectedValue(new InstagramUnreachableError(true));
    await expect(down.sut.fetchProfile(down.device)).rejects.toBeInstanceOf(
      InstagramUnreachableError,
    );
  });

  it("reads nothing of a device that is gone", async () => {
    const { sut, accounts, graph, device } = setup();
    accounts.findCredentialsInternal.mockResolvedValue(null);
    expect(await sut.fetchProfile(device)).toBeNull();
    expect(graph.ownProfile).not.toHaveBeenCalled();
  });
});
