import type { DeviceWebhookHook } from "@pingo/shared-types";

/** One URL of a device: what the delivery loop works on. Its deliveries go in
 *  order, one at a time, and a slow URL does not hold the others. */
export interface DeliveryWork {
  deviceId: string;
  hook: DeviceWebhookHook;
}
