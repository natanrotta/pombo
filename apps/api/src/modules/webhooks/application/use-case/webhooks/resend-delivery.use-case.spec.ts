import { ResendDeliveryUseCase } from "./resend-delivery.use-case";
import { WEBHOOK_DELIVERY_QUEUE } from "@modules/webhooks/domain/value-object/webhook-queues";
import { mockWebhookDeliveriesRepository } from "@modules/webhooks/test/mock-webhook-deliveries.repository";
import { mockQueueProvider } from "@test/mocks";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ResendDeliveryUseCase", () => {
  const deliveries = mockWebhookDeliveriesRepository();
  const queues = mockQueueProvider();
  const sut = new ResendDeliveryUseCase(deliveries, queues);

  beforeEach(() => vi.clearAllMocks());

  it("queues it again, scoped to the account and the device, and wakes its URL", async () => {
    const target = { deviceId: "d", hook: "onReceive" } as const;
    deliveries.resend.mockResolvedValue(target);
    await sut.execute("a", "d", "w");
    expect(deliveries.resend).toHaveBeenCalledWith("a", "d", "w");
    expect(queues.announce).toHaveBeenCalledWith(
      WEBHOOK_DELIVERY_QUEUE,
      target,
    );
  });

  it("reports one that is not there, not dead or not yours", async () => {
    deliveries.resend.mockResolvedValue(null);
    await expect(sut.execute("a", "d", "w")).rejects.toMatchObject({
      code: ErrorCodes.WEBHOOK_DELIVERY_NOT_FOUND,
    });
    expect(queues.announce).not.toHaveBeenCalled();
  });
});
