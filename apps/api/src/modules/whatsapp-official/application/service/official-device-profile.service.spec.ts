import { makeOfficialDevice } from "@modules/devices/test/device.factory";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { OfficialDeviceProfileSource } from "./official-device-profile.service";

function setup() {
  const context = makeOfficialContext();
  const sut = new OfficialDeviceProfileSource(
    context.official,
    context.accounts,
    context.meta,
  );
  return { ...context, sut, device: makeOfficialDevice({ id: "device-1" }) };
}

describe("OfficialDeviceProfileSource", () => {
  it("reads the verified name, the number, the about and the photo", async () => {
    const { sut, meta, accounts, device } = setup();
    expect(await sut.fetchProfile(device)).toEqual({
      name: "Loja",
      about: "Doces",
      handle: "+55 11 99999-0000",
      photo: { data: Buffer.from("photo"), mimeType: "image/jpeg" },
    });
    expect(accounts.findCredentialsInternal).toHaveBeenCalledWith("device-1");
    expect(meta.callsTo("getBusinessProfile")).toEqual([["meta-token", "200"]]);
    expect(meta.callsTo("downloadPicture")).toEqual([
      ["https://pps.whatsapp.net/v/photo.jpg"],
    ]);
  });

  it("has no photo when the profile has none or its link expired", async () => {
    const none = setup();
    none.meta.answer("getBusinessProfile", { about: null, pictureUrl: null });
    expect(await none.sut.fetchProfile(none.device)).toMatchObject({
      about: null,
      photo: null,
    });
    expect(none.meta.callsTo("downloadPicture")).toEqual([]);

    const expired = setup();
    expired.meta.answer("downloadPicture", new MetaApiError(null, "HTTP 403"));
    expect((await expired.sut.fetchProfile(expired.device))?.photo).toBeNull();
  });

  it("raises what may pass, and the old profile stays", async () => {
    const { sut, meta, device } = setup();
    const error = new MetaUnreachableError(true);
    meta.answer("getBusinessProfile", error);
    await expect(sut.fetchProfile(device)).rejects.toBe(error);
  });

  it("reads nothing of a device that is gone", async () => {
    const { sut, meta, accounts, device } = setup();
    accounts.findCredentialsInternal.mockResolvedValue(null);
    expect(await sut.fetchProfile(device)).toBeNull();
    expect(meta.calls).toEqual([]);
  });
});
