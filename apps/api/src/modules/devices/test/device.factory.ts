import {
  Device,
  DeviceProps,
} from "@modules/devices/domain/entity/device.entity";

import {
  InstagramDevice,
  type InstagramDeviceProps,
} from "@modules/devices/domain/entity/instagram-device.entity";
import {
  OfficialDevice,
  type OfficialDeviceProps,
} from "@modules/devices/domain/entity/official-device.entity";

let seq = 0;

const NO_WEBHOOKS = {
  onConnect: null,
  onDisconnect: null,
  onReceive: null,
  onMessageStatus: null,
  onSend: null,
  onAlert: null,
  onWaiting: null,
  onComment: null,
  onMention: null,
};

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
    webhooks: NO_WEBHOOKS,
    lastConnectedAt: null,
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    ...overrides,
  });
}

export function makeOfficialDevice(
  overrides: Partial<OfficialDeviceProps> = {},
): OfficialDevice {
  seq++;
  return new OfficialDevice({
    id: `device-${seq}`,
    accountId: `account-${seq}`,
    name: `device-${seq}`,
    identifier: "5511999990000",
    officialAccountId: "official-account-1",
    wabaId: "100",
    phoneNumberId: `phone-${seq}`,
    displayPhoneNumber: "+55 11 99999-0000",
    verifiedName: "Loja",
    qualityRating: "GREEN",
    status: "ACTIVE",
    statusReason: null,
    statusChangedAt: new Date("2025-01-01"),
    tokenExpiresAt: null,
    firstWebhookAt: null,
    webhookSecret: "secret-".padEnd(64, "0"),
    sealedReceiveSecret: null,
    sealedWaitingSecret: null,
    waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
    waitingSince: null,
    webhooks: NO_WEBHOOKS,
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    ...overrides,
  });
}

export function makeInstagramDevice(
  overrides: Partial<InstagramDeviceProps> = {},
): InstagramDevice {
  seq++;
  return new InstagramDevice({
    id: `device-${seq}`,
    accountId: `account-${seq}`,
    name: `device-${seq}`,
    instagramId: `1784${seq}`.padEnd(17, "0"),
    username: `perfil_${seq}`,
    api: "FACEBOOK",
    status: "ACTIVE",
    statusReason: null,
    statusChangedAt: new Date("2025-01-01"),
    tokenExpiresAt: null,
    firstWebhookAt: null,
    webhookSecret: "secret-".padEnd(64, "0"),
    sealedReceiveSecret: null,
    sealedWaitingSecret: null,
    waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
    waitingSince: null,
    webhooks: NO_WEBHOOKS,
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    ...overrides,
  });
}
