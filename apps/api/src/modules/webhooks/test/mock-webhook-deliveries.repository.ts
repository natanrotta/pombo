import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";

/** How the deliveries are claimed lives in SQL, so specs only script its answers. */
export const mockWebhookDeliveriesRepository = () => ({
  listDead: vi.fn<IWebhookDeliveriesRepository["listDead"]>(),
  resend: vi.fn<IWebhookDeliveriesRepository["resend"]>(),
  findStream: vi.fn<IWebhookDeliveriesRepository["findStream"]>(),
  claimPendingStreams:
    vi.fn<IWebhookDeliveriesRepository["claimPendingStreams"]>(),
  fanOut: vi
    .fn<IWebhookDeliveriesRepository["fanOut"]>()
    .mockResolvedValue(true),
  claimNext: vi
    .fn<IWebhookDeliveriesRepository["claimNext"]>()
    .mockResolvedValue(null),
  nextAttemptAt: vi
    .fn<IWebhookDeliveriesRepository["nextAttemptAt"]>()
    .mockResolvedValue(null),
  listOverdue: vi.fn<IWebhookDeliveriesRepository["listOverdue"]>(),
  markDelivered: vi
    .fn<IWebhookDeliveriesRepository["markDelivered"]>()
    .mockResolvedValue(undefined),
  markFailed: vi
    .fn<IWebhookDeliveriesRepository["markFailed"]>()
    .mockResolvedValue(undefined),
  purge: vi.fn<IWebhookDeliveriesRepository["purge"]>(),
});
