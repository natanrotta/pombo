import {
  Device,
  DeviceProps,
} from "@modules/devices/domain/entity/device.entity";

let seq = 0;

export function makeDevice(overrides: Partial<DeviceProps> = {}): Device {
  seq++;
  return new Device({
    id: `device-${seq}`,
    accountId: `account-${seq}`,
    name: `device-${seq}`,
    identifier: null,
    status: "DISCONNECTED",
    statusReason: null,
    statusCode: null,
    statusChangedAt: null,
    resumeAt: null,
    phoneLastSeenAt: null,
    outreachPausedUntil: null,
    requireApproval: false,
    webhookSecret: "secret-".padEnd(64, "0"),
    sealedReceiveSecret: null,
    sealedWaitingSecret: null,
    waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
    waitingSince: null,
    webhooks: {
      onConnect: null,
      onDisconnect: null,
      onReceive: null,
      onMessageStatus: null,
      onSend: null,
      onAlert: null,
      onWaiting: null,
    },
    lastConnectedAt: null,
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    ...overrides,
  });
}
