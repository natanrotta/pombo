import { makeDevice } from "@modules/devices/test/device.factory";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { WhatsAppDeviceProfileSource } from "./whatsapp-device-profile.service";

describe("WhatsAppDeviceProfileSource", () => {
  const connected = makeDevice({ id: "d-1", status: "CONNECTED" });

  function setup() {
    const gateway = new FakeWhatsAppGateway();
    gateway.ownProfile = { phone: "5511988887777", name: "Loja", about: "Oi" };
    return { gateway, sut: new WhatsAppDeviceProfileSource(gateway) };
  }

  it("reads the session's own profile and photo", async () => {
    const { gateway, sut } = setup();
    gateway.ownAvatar = {
      data: Buffer.from("jpeg"),
      mimeType: "image/jpeg",
      fileName: null,
    };
    expect(await sut.fetchProfile(connected)).toEqual({
      name: "Loja",
      about: "Oi",
      handle: "5511988887777",
      photo: { data: Buffer.from("jpeg"), mimeType: "image/jpeg" },
    });
    expect(gateway.calls).toEqual([
      "fetchOwnProfile:d-1",
      "fetchOwnAvatar:d-1",
    ]);
  });

  it("has nothing to say while the session is not connected", async () => {
    const { gateway, sut } = setup();
    expect(
      await sut.fetchProfile(makeDevice({ status: "DISCONNECTED" })),
    ).toBeNull();
    expect(gateway.calls).toEqual([]);

    // It dropped between the read and the call.
    gateway.ownProfile = null;
    expect(await sut.fetchProfile(connected)).toBeNull();

    gateway.enabled = false;
    expect(await sut.fetchProfile(connected)).toBeNull();
  });

  it("raises what may pass, and the old profile stays", async () => {
    const { gateway, sut } = setup();
    gateway.failure = new Error("connector down");
    await expect(sut.fetchProfile(connected)).rejects.toThrow("connector down");
  });
});
