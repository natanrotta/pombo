import { z } from "zod";
import type { DeviceWebhooks } from "@pingo/shared-types";
import type { QueueDefinition } from "@shared/provider/queue-provider.interface";

export interface DeviceEventsWork {
  deviceId: string;
}

export interface DeliveryWork {
  deviceId: string;
  hook: keyof DeviceWebhooks;
}

/** "This device has new events", of either type. */
export const DEVICE_EVENTS_QUEUE: QueueDefinition<DeviceEventsWork> = {
  name: "device-event-process",
  schema: z.object({ deviceId: z.string() }),
  key: ({ deviceId }) => deviceId,
  mode: "wake",
  concurrency: 8,
  attempts: 5,
  backoffMs: 1000,
};

/** "This URL has something to receive". One job per URL keeps its order, and
 *  keeps a slow one from holding the others. */
export const WEBHOOK_DELIVERY_QUEUE: QueueDefinition<DeliveryWork> = {
  name: "webhook-delivery",
  schema: z.object({
    deviceId: z.string(),
    hook: z.enum([
      "onConnect",
      "onDisconnect",
      "onReceive",
      "onMessageStatus",
      "onSend",
      "onAlert",
      "onWaiting",
    ]),
  }),
  key: ({ deviceId, hook }) => `${deviceId}-${hook}`,
  mode: "wake",
  // It mostly waits for other servers.
  concurrency: 32,
  attempts: 5,
  backoffMs: 1000,
};
