import { DEVICE_WEBHOOK_HOOKS, type DeviceWebhooks } from "@pingo/shared-types";
import { WEBHOOK_DELIVERY_QUEUE } from "./webhook-queues";

describe("WEBHOOK_DELIVERY_QUEUE", () => {
  it("lists every hook of a device", () => {
    expectTypeOf<(typeof DEVICE_WEBHOOK_HOOKS)[number]>().toEqualTypeOf<
      keyof DeviceWebhooks
    >();
  });

  // A job the schema refuses is never delivered, and the sweep announces it
  // again forever.
  it.each(DEVICE_WEBHOOK_HOOKS)("accepts a job of %s", (hook) => {
    const job = { deviceId: "device-1", hook };

    expect(WEBHOOK_DELIVERY_QUEUE.schema.safeParse(job)).toEqual({
      success: true,
      data: job,
    });
  });

  it("refuses a hook that does not exist", () => {
    expect(
      WEBHOOK_DELIVERY_QUEUE.schema.safeParse({
        deviceId: "device-1",
        hook: "onAlert",
      }).success,
    ).toBe(false);
  });

  it("keys a job by its URL", () => {
    expect(
      WEBHOOK_DELIVERY_QUEUE.key({ deviceId: "device-1", hook: "onComment" }),
    ).toBe("device-1-onComment");
  });
});
