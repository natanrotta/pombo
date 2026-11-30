import { DeliverWebhooksUseCase } from "./deliver-webhooks.use-case";
import type { WebhookDelivery } from "@modules/webhooks/domain/entity/webhook-delivery.entity";
import type { DeliveryWork } from "@modules/webhooks/domain/value-object/webhook-queues";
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

  const run = (hook: DeliveryWork["hook"] = "onMessageStatus") =>
    sut.execute({ deviceId, hook });
  const queue = (...claimed: WebhookDelivery[]): void => {
    for (const delivery of claimed) {
      deliveries.claimNext.mockResolvedValueOnce(delivery);
    }
  };
  const deliver = async (attempts = 1): Promise<string> => {
    const delivery = makeWebhookDelivery({ deviceId, attempts });
    queue(delivery);
    await run();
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

  it("delivers for an official device too", async () => {
    const { webhooks } = devices.seedOfficial();
    deviceId = devices.seedOfficial({
      webhookSecret: "meta",
      webhooks: { ...webhooks, onReceive: "https://e.com/r" },
    }).id;
    queue(makeWebhookDelivery({ deviceId, hook: "onReceive" }));
    await run("onReceive");
    expect(sender.sent).toMatchObject([
      { url: "https://e.com/r", secret: "meta", receiverSecret: null },
    ]);
  });

  it("sends what one URL is owed, in order, until there is nothing due", async () => {
    const owed = [1, 2, 3].map(() => makeWebhookDelivery({ deviceId }));
    queue(...owed);

    expect(await run()).toBeNull();

    expect(deliveries.claimNext).toHaveBeenCalledTimes(4);
    for (const [target] of deliveries.claimNext.mock.calls) {
      expect(target).toEqual({ deviceId, hook: "onMessageStatus" });
    }
    expect(sender.sent.map(({ event }) => event.eventId)).toEqual(
      owed.map(({ event }) => event!.eventId),
    );
  });

  it("says when the URL has to be looked at again", async () => {
    const next = new Date(now + 60_000);
    deliveries.nextAttemptAt.mockResolvedValue(next);
    expect(await run()).toEqual(next);
    expect(deliveries.nextAttemptAt).toHaveBeenCalledWith({
      deviceId,
      hook: "onMessageStatus",
    });
  });

  it("gives its turn to the other URLs after a while", async () => {
    const due = new Date(now);
    deliveries.claimNext.mockImplementation(async () =>
      makeWebhookDelivery({ deviceId }),
    );
    deliveries.nextAttemptAt.mockResolvedValue(due);
    vi.spyOn(sender, "send").mockImplementation(async () => {
      vi.advanceTimersByTime(4000);
      return { ok: true, statusCode: 200 };
    });

    expect(await run()).toEqual(due);
    expect(deliveries.markDelivered).toHaveBeenCalledTimes(3);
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
    for (const hook of ["onReceive", "onMessageStatus", "onWaiting"] as const) {
      queue(makeWebhookDelivery({ deviceId, hook }));
      await run(hook);
    }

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
    queue(...unreadable);

    await run();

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
    const leaseUntil = deliveries.claimNext.mock.calls[0]![1].getTime();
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

  it("a result that cannot be saved stops the URL: the next one never goes first", async () => {
    queue(makeWebhookDelivery({ deviceId }), makeWebhookDelivery({ deviceId }));
    deliveries.markDelivered.mockRejectedValueOnce(new Error("db down"));

    await expect(run()).rejects.toThrow("db down");

    expect(sender.sent).toHaveLength(1);
    expect(deliveries.claimNext).toHaveBeenCalledTimes(1);
  });

  it("a failed delivery holds back its URL, and says until when", async () => {
    sender.result = {
      ok: false,
      retryable: true,
      statusCode: 503,
      error: "http_error",
    };
    const retryAt = new Date(now + 10_000);
    deliveries.nextAttemptAt.mockResolvedValue(retryAt);
    queue(makeWebhookDelivery({ deviceId }));
    expect(await run()).toEqual(retryAt);
    expect(sender.sent).toHaveLength(1);
  });
});
