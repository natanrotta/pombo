import { DownloadMediaUseCase } from "./download-media.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("DownloadMediaUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository("a");
  const gateway = new FakeWhatsAppGateway();
  const sut = new DownloadMediaUseCase(devices, conversations, gateway);
  const device = devices.seed({ accountId: "a" });
  const add = (hasMedia: boolean, deviceId = device.id): string =>
    conversations.addMessage({ deviceId, chatJid: "1@lid", hasMedia }).id;

  beforeEach(() => {
    gateway.calls.length = 0;
  });

  it("fetches the file from WhatsApp", async () => {
    const id = add(true);
    expect(await sut.execute("a", device.id, id)).toEqual(gateway.media);
    expect(gateway.calls).toEqual([`downloadMedia:${device.id}:${id}`]);
  });

  it("does not bother WhatsApp for a message without a file", async () => {
    await expect(sut.execute("a", device.id, add(false))).rejects.toMatchObject(
      { code: ErrorCodes.MEDIA_UNAVAILABLE },
    );
    expect(gateway.calls).toEqual([]);
  });

  it("is only for an unofficial device", async () => {
    const { id } = devices.seedOfficial({ accountId: "a" });
    await expect(sut.execute("a", id, add(true, id))).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_TYPE_MISMATCH,
    });
    expect(gateway.calls).toEqual([]);
  });

  it("never opens a file of another account or another device", async () => {
    for (const [account, id] of [
      ["b", add(true)],
      ["a", add(true, "another-device")],
    ] as const) {
      await expect(sut.execute(account, device.id, id)).rejects.toMatchObject({
        code: ErrorCodes.MESSAGE_NOT_FOUND,
      });
    }
    expect(gateway.calls).toEqual([]);
  });
});
