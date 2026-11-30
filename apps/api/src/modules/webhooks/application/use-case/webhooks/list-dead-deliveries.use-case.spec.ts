import { ListDeadDeliveriesUseCase } from "./list-dead-deliveries.use-case";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockWebhookDeliveriesRepository } from "@modules/webhooks/test/mock-webhook-deliveries.repository";
import { makeWebhookDelivery } from "@modules/webhooks/test/webhook-delivery.factory";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ListDeadDeliveriesUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const deliveries = mockWebhookDeliveriesRepository();
  const sut = new ListDeadDeliveriesUseCase(devices, deliveries);
  const device = devices.seed({ accountId: "a" });

  it("lists them, scoped to the account", async () => {
    const dead = makeWebhookDelivery();
    deliveries.listDead.mockResolvedValue([dead]);
    expect(await sut.execute("a", device.id)).toEqual([dead.toJSON()]);
    expect(deliveries.listDead).toHaveBeenCalledWith("a", device.id, 50);
  });

  it("never reads another account's device", async () => {
    deliveries.listDead.mockClear();
    await expect(sut.execute("b", device.id)).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(deliveries.listDead).not.toHaveBeenCalled();
  });
});
