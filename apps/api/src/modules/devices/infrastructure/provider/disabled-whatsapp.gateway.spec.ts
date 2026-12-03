import { DisabledWhatsAppGateway } from "./disabled-whatsapp.gateway";
import { ErrorCodes } from "@shared/error/error-codes";

describe("DisabledWhatsAppGateway", () => {
  const sut = new DisabledWhatsAppGateway();

  it("says it is off, has no QR and lets a device be deleted", async () => {
    expect(sut.isEnabled()).toBe(false);
    expect(await sut.getQr()).toBeNull();
    await expect(sut.logout()).resolves.toBeUndefined();
  });

  it.each([
    "connect",
    "pause",
    "requestPairingCode",
    "listGroups",
    "resolveRecipient",
    "sendReadReceipts",
    "downloadMedia",
    "fetchAvatar",
    "fetchOwnProfile",
    "fetchOwnAvatar",
    "requestHistory",
  ] as const)("refuses %s", async (method) => {
    await expect(sut[method]()).rejects.toMatchObject({
      code: ErrorCodes.WA_GATEWAY_DISABLED,
    });
  });
});
