import { ListDeviceGroupsUseCase } from "./list-device-groups.use-case";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ListDeviceGroupsUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let gateway: FakeWhatsAppGateway;
  let sut: ListDeviceGroupsUseCase;

  beforeEach(() => {
    devices = new InMemoryDevicesRepository();
    gateway = new FakeWhatsAppGateway();
    sut = new ListDeviceGroupsUseCase(devices, gateway);
  });

  it("returns the groups of the device", async () => {
    const device = devices.seed({ accountId: "a" });
    gateway.groups = [{ jid: "1@g.us", name: "Família" }];
    expect(await sut.execute("a", device.id)).toEqual(gateway.groups);
  });

  it("reports an offline device instead of an empty list", async () => {
    const device = devices.seed({ accountId: "a" });
    gateway.failure = new ServiceUnavailableError(
      "offline",
      undefined,
      ErrorCodes.DEVICE_OFFLINE,
    );
    await expect(sut.execute("a", device.id)).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_OFFLINE,
    });
  });

  it("never reads another account's groups", async () => {
    const device = devices.seed({ accountId: "a" });
    await expect(sut.execute("b", device.id)).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(gateway.calls).toEqual([]);
  });
});
