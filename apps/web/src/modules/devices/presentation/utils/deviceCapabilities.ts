import { DEVICE_TYPE_WEBHOOKS } from "@pingo/shared-types";
import type {
  Device,
  DeviceType,
  DeviceWebhooks,
} from "@/modules/devices/domain/entities/Device";

/** `onWaiting` has a section of its own. */
export type EventHook = Exclude<keyof DeviceWebhooks, "onWaiting">;

/** The hooks a type calls, in the order of the screen, but `onWaiting`. */
const eventHooksOf = (type: DeviceType): readonly EventHook[] =>
  DEVICE_TYPE_WEBHOOKS[type].filter(
    (hook): hook is EventHook => hook !== "onWaiting",
  );

/** What the sandbox can send. */
type SendType =
  "text" | "image" | "audio" | "video" | "document" | "group" | "template";

interface DeviceCapabilities {
  /** The webhooks the type calls (`DEVICE_TYPE_WEBHOOKS`), but `onWaiting`.
   *  Only these are shown and saved. */
  webhooks: readonly EventHook[];
  sendTypes: readonly SendType[];
  /** Files are uploaded first. Otherwise, a send takes a URL or base64. */
  uploadsMedia: boolean;
  /** A phone needs its country code, because nothing looks the number up. */
  needsCountryCode: boolean;
  /** Message templates, the only thing to send out of the 24 h window. */
  hasTemplates: boolean;
  /** A person can only be answered freely for 24 h. It also has no groups. */
  hasMessagingWindow: boolean;
  /** Its chats show how many messages were not marked as read. */
  showsUnread: boolean;
  /** The statuses in which a message can leave now. */
  sendableStatuses: ReadonlySet<Device["status"]>;
  onlineStatus: Device["status"];
  /** Almost there: it waits for a person, or for Meta. */
  pendingStatuses: ReadonlySet<Device["status"]>;
  /** A session of the connector: it is paired, connected and disconnected,
   *  and its pending states settle in seconds. Meta's APIs have none. */
  hasSession: boolean;
}

/**
 * What each type of device can do. Ask here instead of comparing the type.
 * (Components that need the fields of one type narrow it once, at their root.)
 */
export const DEVICE_CAPABILITIES: Record<DeviceType, DeviceCapabilities> = {
  WHATSAPP: {
    webhooks: eventHooksOf("WHATSAPP"),
    sendTypes: ["text", "image", "audio", "video", "document", "group"],
    uploadsMedia: false,
    needsCountryCode: false,
    hasTemplates: false,
    hasMessagingWindow: false,
    showsUnread: false,
    sendableStatuses: new Set(["CONNECTED"]),
    onlineStatus: "CONNECTED",
    pendingStatuses: new Set(["QR_PENDING", "CONNECTING"]),
    hasSession: true,
  },
  WHATSAPP_OFFICIAL: {
    webhooks: eventHooksOf("WHATSAPP_OFFICIAL"),
    sendTypes: ["text", "image", "audio", "document", "template"],
    uploadsMedia: true,
    needsCountryCode: true,
    hasTemplates: true,
    hasMessagingWindow: true,
    showsUnread: true,
    sendableStatuses: new Set(["ACTIVE", "PENDING_WEBHOOK"]),
    onlineStatus: "ACTIVE",
    pendingStatuses: new Set(["PENDING_WEBHOOK"]),
    hasSession: false,
  },
  INSTAGRAM: {
    webhooks: eventHooksOf("INSTAGRAM"),
    // The sandbox sends to a phone number, which an account of Instagram has
    // no use for: it only answers whoever wrote to it.
    sendTypes: [],
    uploadsMedia: true,
    needsCountryCode: false,
    hasTemplates: false,
    hasMessagingWindow: true,
    showsUnread: true,
    sendableStatuses: new Set(["ACTIVE", "PENDING_WEBHOOK"]),
    onlineStatus: "ACTIVE",
    pendingStatuses: new Set(["PENDING_WEBHOOK"]),
    hasSession: false,
  },
};

type DeviceState = Pick<Device, "type" | "status">;

export type DevicePhase = "online" | "pending" | "offline";

/** The state of any device, for counters, filters and cards. */
export function devicePhase({ type, status }: DeviceState): DevicePhase {
  const { onlineStatus, pendingStatuses } = DEVICE_CAPABILITIES[type];
  if (status === onlineStatus) return "online";
  return pendingStatuses.has(status) ? "pending" : "offline";
}

/** A session on its way up or down: the list watches it closely. */
export const isSettling = (device: DeviceState): boolean =>
  DEVICE_CAPABILITIES[device.type].hasSession &&
  devicePhase(device) === "pending";

export const canSendNow = ({ type, status }: DeviceState): boolean =>
  DEVICE_CAPABILITIES[type].sendableStatuses.has(status);
