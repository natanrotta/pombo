import { DeliverWebhooksUseCase } from "./deliver-webhooks.use-case";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { FakeWebhookSender } from "@modules/webhooks/test/fake-webhook-sender";
import { mockWebhookDeliveriesRepository } from "@modules/webhooks/test/mock-webhook-deliveries.repository";
import { makeWebhookDelivery } from "@modules/webhooks/test/webhook-delivery.factory";
import {
  fakeContentCipher,
  mockAppConfig,
  mockLoggerProvider,
} from "@test/mocks";
import {
  receiveSecretContext,
  waitingSecretContext,
} from "@modules/devices/domain/entity/device.entity";

describe("DeliverWebhooksUseCase", () => {
  const now = new Date("2025-01-01T12:00:00Z").getTime();
  let devices: InMemoryDevicesRepository;
  let deliveries: ReturnType<typeof mockWebhookDeliveriesRepository>;
  let sender: FakeWebhookSender;
  let sut: DeliverWebhooksUseCase;
  let deviceId: string;
  const logger = mockLoggerProvider();
  const cipher = fakeContentCipher();

  const deliver = async (attempts = 1): Promise<string> => {
    const delivery = makeWebhookDelivery({ deviceId, attempts });
    deliveries.claimDue.mockResolvedValue([delivery]);
    expect(await sut.execute()).toBe(1);
    return delivery.id;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now });
    devices = new InMemoryDevicesRepository();
    deliveries = mockWebhookDeliveriesRepository();
    sender = new FakeWebhookSender();
    sut = new DeliverWebhooksUseCase(
      deliveries,
      devices,
      sender,
      cipher,
      mockAppConfig({
        WEBHOOK_MAX_ATTEMPTS: 20,
        WEBHOOK_RETRY_BASE_DELAY_MS: 10_000,
      }),
      logger,
    );
    const device = devices.seed({ webhookSecret: "secret" });
    deviceId = device.id;
    devices.patch(deviceId, {
      webhooks: { ...device.webhooks, onMessageStatus: "https://e.com/s" },
    });
  });
  afterEach(() => vi.useRealTimers());

  it("sends to the device's current URL, signed with its secret", async () => {
    const id = await deliver();
    expect(sender.sent[0]).toMatchObject({
      url: "https://e.com/s",
      secret: "secret",
    });
    expect(deliveries.markDelivered).toHaveBeenCalledWith(id, 200);
  });

  it("uses the receiver's secret only for what that receiver gets", async () => {
    devices.patch(deviceId, {
      sealedReceiveSecret: cipher.seal(
        receiveSecretContext(deviceId),
        "whsec_c2VjcmV0",
      ),
      sealedWaitingSecret: cipher.seal(
        waitingSecretContext(deviceId),
        "whsec_d2FpdA==",
      ),
      webhooks: {
        ...(await devices.findByIdInternal(deviceId))!.webhooks,
        onReceive: "https://e.com/r",
        onWaiting: "https://e.com/w",
      },
    });
    deliveries.claimDue.mockResolvedValue([
      makeWebhookDelivery({ deviceId, hook: "onReceive" }),
      makeWebhookDelivery({ deviceId, hook: "onMessageStatus" }),
      makeWebhookDelivery({ deviceId, hook: "onWaiting" }),
    ]);

    await sut.execute();

    expect(
      sender.sent.map(({ url, receiverSecret }) => [url, receiverSecret]),
    ).toEqual([
      ["https://e.com/r", "whsec_c2VjcmV0"],
      ["https://e.com/s", null],
      ["https://e.com/w", "whsec_d2FpdA=="],
    ]);
  });

  it("gives up, and sends nothing unsigned, when something was sealed with another key", async () => {
    devices.patch(deviceId, {
      sealedReceiveSecret: cipher.seal("another-device", "whsec_c2VjcmV0"),
      webhooks: {
        ...(await devices.findByIdInternal(deviceId))!.webhooks,
        onReceive: "https://e.com/r",
      },
    });
    const unreadable = [
      makeWebhookDelivery({ deviceId, hook: "onReceive" }),
      makeWebhookDelivery({ deviceId, event: null }),
    ];
    deliveries.claimDue.mockResolvedValue(unreadable);

    await sut.execute();

    expect(sender.sent).toEqual([]);
    for (const { id } of unreadable) {
      expect(deliveries.markFailed).toHaveBeenCalledWith(id, {
        statusCode: null,
        error: "unreadable",
        retryAt: null,
      });
    }
  });

  it("leases a delivery for longer than a request can take", async () => {
    await deliver();
    const leaseUntil = deliveries.claimDue.mock.calls[0]![1].getTime();
    expect(leaseUntil - now).toBeGreaterThan(
      mockAppConfig().WEBHOOK_TIMEOUT_MS * 2,
    );
  });

  it.each([
    [1, 10_000],
    [2, 20_000],
    [4, 80_000],
    [19, 3_600_000],
  ])("after attempt %i waits %i ms", async (attempts, wait) => {
    sender.result = {
      ok: false,
      retryable: true,
      statusCode: 503,
      error: "http_error",
    };
    const id = await deliver(attempts);
    expect(deliveries.markFailed).toHaveBeenCalledWith(id, {
      statusCode: 503,
      error: "http_error",
      retryAt: new Date(now + wait),
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    ["the last attempt failed", 20, true],
    ["the receiver refused it", 1, false],
  ])("gives up when %s", async (_why, attempts, retryable) => {
    sender.result = {
      ok: false,
      retryable,
      statusCode: 400,
      error: "http_error",
    };
    const id = await deliver(attempts);
    expect(deliveries.markFailed).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ retryAt: null }),
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("e.com");
  });

  it("keeps as dead what no longer has a URL", async () => {
    devices.patch(deviceId, { webhookSecret: null });
    const id = await deliver();
    expect(sender.sent).toEqual([]);
    expect(deliveries.markFailed).toHaveBeenCalledWith(id, {
      statusCode: null,
      error: "no_url",
      retryAt: null,
    });
  });

  it("one failure does not hold back the rest of the batch", async () => {
    const [first, second] = [
      makeWebhookDelivery({ deviceId }),
      makeWebhookDelivery({ deviceId }),
    ];
    deliveries.claimDue.mockResolvedValue([first, second]);
    deliveries.markDelivered.mockRejectedValueOnce(new Error("db down"));

    expect(await sut.execute()).toBe(2);

    expect(deliveries.markDelivered).toHaveBeenCalledWith(second.id, 200);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
