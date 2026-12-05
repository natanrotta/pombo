import { ResendDeliveryUseCase } from "./resend-delivery.use-case";
import { mockWebhookDeliveriesRepository } from "@modules/webhooks/test/mock-webhook-deliveries.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ResendDeliveryUseCase", () => {
  const deliveries = mockWebhookDeliveriesRepository();
  const sut = new ResendDeliveryUseCase(deliveries);

  beforeEach(() => vi.clearAllMocks());

  it("makes it pending again, scoped to the account and the device: the delivery loop sends it", async () => {
    deliveries.resend.mockResolvedValue({ deviceId: "d", hook: "onReceive" });
    await expect(sut.execute("a", "d", "w")).resolves.toBeUndefined();
    expect(deliveries.resend).toHaveBeenCalledWith("a", "d", "w");
  });

  it("reports one that is not there, not dead or not yours", async () => {
    deliveries.resend.mockResolvedValue(null);
    await expect(sut.execute("a", "d", "w")).rejects.toMatchObject({
      code: ErrorCodes.WEBHOOK_DELIVERY_NOT_FOUND,
    });
  });
});
