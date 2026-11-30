import { FakeDeviceEventsListener } from "@modules/events/test/fake-device-events.listener";
import { mockDeadLettersRepository } from "@modules/queues/test/mock-dead-letters.repository";
import {
  DeliverWebhooksUseCase,
  RelayEventsUseCase,
} from "@modules/webhooks/application/use-case/webhooks";
import {
  DEVICE_EVENTS_QUEUE,
  type DeliveryWork,
  type DeviceEventsWork,
  WEBHOOK_DELIVERY_QUEUE,
} from "@modules/webhooks/domain/value-object/webhook-queues";
import { mockWebhookDeliveriesRepository } from "@modules/webhooks/test/mock-webhook-deliveries.repository";
import type {
  QueueFailure,
  QueueHandler,
  WorkSource,
} from "@shared/provider/queue-provider.interface";
import { mockQueueProvider } from "@test/mocks";
import { DI_TOKENS } from "@core/container/tokens";
import { listenToDeviceEvents, registerWebhookQueues } from "./webhook.job";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));

describe("the webhook queues", () => {
  const now = new Date("2025-01-01T12:00:00Z");
  const relay = vi.fn<(deviceId: string) => Promise<boolean>>();
  const deliver = vi.fn<(target: DeliveryWork) => Promise<Date | null>>();
  const target: DeliveryWork = { deviceId: "d", hook: "onReceive" };
  const later = (ms: number) => new Date(now.getTime() + ms);
  let queues: ReturnType<typeof mockQueueProvider>;
  let deliveries: ReturnType<typeof mockWebhookDeliveriesRepository>;
  let deadLetters: ReturnType<typeof mockDeadLettersRepository>;
  let listener: FakeDeviceEventsListener;

  const registered = <T>(name: string) => {
    const call = queues.register.mock.calls.find(
      ([queue]) => (queue as { name: string }).name === name,
    ) as unknown as [unknown, QueueHandler<T>, WorkSource<T>];
    return {
      run: (data: T) => call[1]({ data }),
      source: call[2],
    };
  };
  const events = () => registered<DeviceEventsWork>(DEVICE_EVENTS_QUEUE.name);
  const urls = () => registered<DeliveryWork>(WEBHOOK_DELIVERY_QUEUE.name);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now });
    queues = mockQueueProvider();
    deliveries = mockWebhookDeliveriesRepository();
    deadLetters = mockDeadLettersRepository();
    listener = new FakeDeviceEventsListener();
    registry
      .set(DI_TOKENS.WebhookDeliveriesRepository, deliveries)
      .set(DI_TOKENS.DeadLettersRepository, deadLetters)
      .set(DI_TOKENS.DeviceEventsListener, listener)
      .set(RelayEventsUseCase, { execute: relay })
      .set(DeliverWebhooksUseCase, { execute: deliver });
    registerWebhookQueues(queues);
  });
  afterEach(() => vi.useRealTimers());

  it("a device with more events goes to the end of the line", async () => {
    relay.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await events().run({ deviceId: "d" });
    expect(queues.announce).not.toHaveBeenCalled();
    await events().run({ deviceId: "d" });
    expect(relay).toHaveBeenCalledWith("d");
    expect(queues.announce).toHaveBeenCalledWith(DEVICE_EVENTS_QUEUE, {
      deviceId: "d",
    });
  });

  it.each([
    ["nothing is left", null, []],
    ["one waits for its retry", later(5000), [5000]],
    ["one is late", later(-5000), [0]],
  ])("a URL comes back when it has to: %s", async (_case, next, delays) => {
    deliver.mockResolvedValue(next);
    await urls().run(target);
    expect(deliver).toHaveBeenCalledWith(target);
    expect(queues.announce.mock.calls).toEqual(
      delays.map((delay) => [WEBHOOK_DELIVERY_QUEUE, target, delay]),
    );
  });

  it("sweeps only what is late, and never as stuck", async () => {
    deliveries.claimPendingStreams.mockResolvedValue(["d"]);
    deliveries.listOverdue.mockResolvedValue([target]);
    expect(await events().source.claimPending(now, 7)).toEqual([
      { data: { deviceId: "d" }, since: null },
    ]);
    expect(await urls().source.claimPending(now, 7)).toEqual([
      { data: target, since: null },
    ]);
    expect(deliveries.claimPendingStreams).toHaveBeenCalledWith(
      later(-15_000),
      now,
      7,
    );
    expect(deliveries.listOverdue).toHaveBeenCalledWith(later(-15_000), 7);
  });

  it("knows whether a device is up to date", async () => {
    const state = () => events().source.stateOf({ deviceId: "d" });
    deliveries.findStream.mockResolvedValueOnce(null);
    expect(await state()).toBe("gone");
    deliveries.findStream.mockResolvedValueOnce({ relayedSeq: 1, lastSeq: 2 });
    expect(await state()).toBe("pending");
    deliveries.findStream.mockResolvedValueOnce({ relayedSeq: 2, lastSeq: 2 });
    expect(await state()).toBe("done");
  });

  it.each([
    ["done", null],
    ["done", later(60_000)],
    ["done", later(-15_000)],
    ["pending", later(-15_001)],
  ] as const)(
    "a URL is %s when its next attempt is at %s",
    async (state, at) => {
      deliveries.nextAttemptAt.mockResolvedValue(at);
      expect(await urls().source.stateOf(target)).toBe(state);
    },
  );

  it("a failure becomes a dead letter, and can always run again", async () => {
    const failure = { key: "k" } as QueueFailure<DeviceEventsWork> &
      QueueFailure<DeliveryWork>;
    for (const { source } of [events(), urls()]) {
      await (source as WorkSource<unknown>).fail(failure);
      expect(await (source as WorkSource<unknown>).reopen({})).toBe(true);
    }
    expect(deadLetters.record.mock.calls).toEqual([[failure], [failure]]);
  });

  it("each new event becomes a job", () => {
    listenToDeviceEvents(queues);
    listener.emit("d");
    expect(queues.announce.mock.calls).toEqual([
      [DEVICE_EVENTS_QUEUE, { deviceId: "d" }],
    ]);
  });

  it("the keys tell the work apart, and the schemas refuse anything else", () => {
    expect(DEVICE_EVENTS_QUEUE.key({ deviceId: "d" })).toBe("d");
    expect(WEBHOOK_DELIVERY_QUEUE.key(target)).toBe("d-onReceive");
    expect(WEBHOOK_DELIVERY_QUEUE.schema.safeParse(target).success).toBe(true);
    for (const data of [{}, { ...target, hook: "onNothing" }]) {
      expect(WEBHOOK_DELIVERY_QUEUE.schema.safeParse(data).success).toBe(false);
    }
  });
});
