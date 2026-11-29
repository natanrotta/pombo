import { ResendDeliveryUseCase } from "./resend-delivery.use-case";
import { mockWebhookDeliveriesRepository } from "@modules/webhooks/test/mock-webhook-deliveries.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ResendDeliveryUseCase", () => {
  const deliveries = mockWebhookDeliveriesRepository();
  const sut = new ResendDeliveryUseCase(deliveries);

  it("queues it again, scoped to the account and the device", async () => {
    deliveries.resend.mockResolvedValue(true);
    await sut.execute("a", "d", "w");
    expect(deliveries.resend).toHaveBeenCalledWith("a", "d", "w");
  });

  it("reports one that is not there, not dead or not yours", async () => {
    deliveries.resend.mockResolvedValue(false);
    await expect(sut.execute("a", "d", "w")).rejects.toMatchObject({
      code: ErrorCodes.WEBHOOK_DELIVERY_NOT_FOUND,
    });
  });
});
