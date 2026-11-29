import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";

/** The queue's behavior lives in SQL, so specs only script its answers. */
export const mockWebhookDeliveriesRepository = () => ({
  listDead: vi.fn<IWebhookDeliveriesRepository["listDead"]>(),
  resend: vi.fn<IWebhookDeliveriesRepository["resend"]>(),
  findPendingStreams:
    vi.fn<IWebhookDeliveriesRepository["findPendingStreams"]>(),
  postponeStream: vi
    .fn<IWebhookDeliveriesRepository["postponeStream"]>()
    .mockResolvedValue(undefined),
  fanOut: vi
    .fn<IWebhookDeliveriesRepository["fanOut"]>()
    .mockResolvedValue(true),
  claimDue: vi.fn<IWebhookDeliveriesRepository["claimDue"]>(),
  markDelivered: vi
    .fn<IWebhookDeliveriesRepository["markDelivered"]>()
    .mockResolvedValue(undefined),
  markFailed: vi
    .fn<IWebhookDeliveriesRepository["markFailed"]>()
    .mockResolvedValue(undefined),
  purge: vi.fn<IWebhookDeliveriesRepository["purge"]>(),
});
