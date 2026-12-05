import { DI_TOKENS } from "@core/container/tokens";
import { FakeDeviceEventsListener } from "@modules/events/test/fake-device-events.listener";
import {
  DeliverWebhooksUseCase,
  RelayEventsUseCase,
} from "@modules/webhooks/application/use-case/webhooks";
import type { DeliveryWork } from "@modules/webhooks/domain/value-object/delivery-work";
import { mockWebhookDeliveriesRepository } from "@modules/webhooks/test/mock-webhook-deliveries.repository";
import {
  DELIVERY_SLOTS,
  RELAY_BATCH,
  RELAY_LEASE_MS,
  startWebhookLoop,
  WebhookLoop,
} from "./webhook.job";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));

const target = (deviceId: string): DeliveryWork => ({
  deviceId,
  hook: "onReceive",
});

/** A promise that the test ends. */
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
};

describe("the webhook loop", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const relay = { execute: vi.fn<(deviceId: string) => Promise<boolean>>() };
  const deliver = {
    execute: vi.fn<(target: DeliveryWork) => Promise<Date | null>>(),
  };
  const logger = { error: vi.fn() };
  let deliveries: ReturnType<typeof mockWebhookDeliveriesRepository>;
  let loop: WebhookLoop;

  beforeEach(() => {
    vi.clearAllMocks();
    deliveries = mockWebhookDeliveriesRepository();
    deliveries.claimPendingStreams.mockResolvedValue([]);
    deliveries.listOverdue.mockResolvedValue([]);
    relay.execute.mockResolvedValue(false);
    deliver.execute.mockResolvedValue(null);
    loop = new WebhookLoop(deliveries, relay, deliver, logger);
  });

  it("relays the woken devices and the ones whose lease ended, each once", async () => {
    deliveries.claimPendingStreams.mockResolvedValueOnce(["b", "c"]);
    loop.wake("a");
    loop.wake("b");
    await loop.run(now);
    expect(deliveries.claimPendingStreams).toHaveBeenCalledWith(
      new Date(now.getTime() - RELAY_LEASE_MS),
      now,
      RELAY_BATCH,
    );
    expect(relay.execute.mock.calls).toEqual([["a"], ["b"], ["c"]]);
    await loop.run(now);
    expect(relay.execute).toHaveBeenCalledTimes(3);
  });

  it("a device with more events goes on in the next round", async () => {
    relay.execute.mockResolvedValueOnce(true);
    loop.wake("a");
    await loop.run(now);
    await loop.run(now);
    expect(relay.execute.mock.calls).toEqual([["a"], ["a"]]);
  });

  it("a device that fails does not stop the others, and says nothing of them", async () => {
    relay.execute.mockRejectedValueOnce(new TypeError("db down"));
    loop.wake("a");
    loop.wake("b");
    await expect(loop.run(now)).resolves.toBeUndefined();
    expect(relay.execute).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith(
      { job: "webhooks", deviceId: "a", error: "TypeError" },
      expect.any(String),
    );
  });

  it("delivers the URLs that are due, without waiting for them", async () => {
    deliveries.listOverdue.mockResolvedValue([target("a"), target("b")]);
    const slow = deferred();
    deliver.execute.mockReturnValueOnce(slow.promise.then(() => null));
    await loop.run(now);
    expect(deliveries.listOverdue).toHaveBeenCalledWith(now, DELIVERY_SLOTS);
    expect(deliver.execute.mock.calls).toEqual([[target("a")], [target("b")]]);
    slow.resolve();
    await loop.drain();
  });

  it("never delivers one URL twice at once in a process", async () => {
    deliveries.listOverdue.mockResolvedValue([target("a")]);
    const slow = deferred();
    deliver.execute.mockReturnValueOnce(slow.promise.then(() => null));
    await loop.run(now);
    await loop.run(now);
    expect(deliver.execute).toHaveBeenCalledTimes(1);
    slow.resolve();
    await loop.drain();
    await loop.run(now);
    expect(deliver.execute).toHaveBeenCalledTimes(2);
  });

  it("delivers at most its slots at once", async () => {
    const many = Array.from({ length: DELIVERY_SLOTS + 5 }, (_, i) =>
      target(`d-${i}`),
    );
    deliveries.listOverdue.mockResolvedValue(many);
    const slow = deferred();
    deliver.execute.mockReturnValue(slow.promise.then(() => null));
    await loop.run(now);
    expect(deliver.execute).toHaveBeenCalledTimes(DELIVERY_SLOTS);
    await loop.run(now);
    expect(deliveries.listOverdue).toHaveBeenCalledTimes(1);
    slow.resolve();
    await loop.drain();
  });

  it("a URL that fails is logged, and frees its slot", async () => {
    deliveries.listOverdue.mockResolvedValue([target("a")]);
    deliver.execute.mockRejectedValueOnce(new RangeError("boom"));
    await loop.run(now);
    await loop.drain();
    expect(logger.error).toHaveBeenCalledWith(
      {
        job: "webhooks",
        deviceId: "a",
        hook: "onReceive",
        error: "RangeError",
      },
      expect.any(String),
    );
    await loop.run(now);
    expect(deliver.execute).toHaveBeenCalledTimes(2);
  });

  describe("started in a process", () => {
    let listener: FakeDeviceEventsListener;

    beforeEach(() => {
      vi.useFakeTimers({ now });
      listener = new FakeDeviceEventsListener();
      registry
        .set(DI_TOKENS.WebhookDeliveriesRepository, deliveries)
        .set(DI_TOKENS.DeviceEventsListener, listener)
        .set(RelayEventsUseCase, relay)
        .set(DeliverWebhooksUseCase, deliver);
    });
    afterEach(() => vi.useRealTimers());

    it("a new event is relayed in the next round", async () => {
      const stop = startWebhookLoop(logger);
      await vi.advanceTimersByTimeAsync(0);
      listener.emit("a");
      await vi.advanceTimersByTimeAsync(1_000);
      expect(relay.execute).toHaveBeenCalledWith("a");
      await stop();
    });

    it("stops listening, then waits for the deliveries in progress", async () => {
      deliveries.listOverdue.mockResolvedValueOnce([target("a")]);
      const slow = deferred();
      deliver.execute.mockReturnValueOnce(slow.promise.then(() => null));
      const stop = startWebhookLoop(logger);
      await vi.advanceTimersByTimeAsync(0);
      let stopped = false;
      const stopping = stop().then(() => (stopped = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(listener.size).toBe(0);
      expect(stopped).toBe(false);
      slow.resolve();
      await stopping;
      expect(stopped).toBe(true);
    });
  });
});
