import type { TFunction } from "i18next";
import { formatDateTime } from "@/shared/utils/date";
import { formatPhoneDisplay } from "@/shared/utils/phone";
import type { Device } from "@/modules/devices/domain/entities/Device";

export interface DeviceInfoItem {
  /** Stable, for the React key. */
  key: string;
  label: string;
  value: string;
  /** The accessible name of its copy button; only IDs people paste elsewhere
   *  are copied. */
  copyLabel?: string;
  isMono?: boolean;
}

/** The read-only data of a device, in the order of the overview (`.ro`).
 *  `t` is the `devices` namespace. */
export function deviceInfo(device: Device, t: TFunction): DeviceInfoItem[] {
  return [...channelInfo(device, t), ...profileInfo(device, t)];
}

/** What the provider shows of the device itself, once it was read. */
function profileInfo(device: Device, t: TFunction): DeviceInfoItem[] {
  const { name, about } = device.profile;
  return [
    ...(name
      ? [{ key: "profileName", label: t("detail.profile.name"), value: name }]
      : []),
    ...(about
      ? [
          {
            key: "profileAbout",
            label: t("detail.profile.about"),
            value: about,
          },
        ]
      : []),
  ];
}

function channelInfo(device: Device, t: TFunction): DeviceInfoItem[] {
  switch (device.type) {
    case "WHATSAPP":
      return [
        {
          key: "number",
          label: t("detail.identifier"),
          value: device.identifier
            ? formatPhoneDisplay(device.identifier)
            : t("list.notPaired"),
          isMono: device.identifier !== null,
        },
        {
          key: "connection",
          label: t("detail.connectionMethod"),
          value: t("detail.qrCode"),
        },
        {
          key: "lastConnected",
          label: t("detail.lastConnected"),
          value: device.lastConnectedAt
            ? formatDateTime(device.lastConnectedAt)
            : t("list.neverConnected"),
        },
      ];
    case "WHATSAPP_OFFICIAL":
      return [
        {
          key: "number",
          label: t("detail.identifier"),
          value: device.displayPhoneNumber,
          isMono: true,
        },
        {
          key: "verifiedName",
          label: t("official.verifiedName"),
          value: device.verifiedName ?? "—",
        },
        {
          key: "quality",
          label: t("official.quality"),
          value: device.qualityRating
            ? t(`official.qualityRating.${device.qualityRating}`, {
                defaultValue: device.qualityRating,
              })
            : "—",
        },
        {
          key: "wabaId",
          label: t("official.wabaId"),
          value: device.wabaId,
          copyLabel: t("official.copyWabaId"),
          isMono: true,
        },
        {
          key: "phoneNumberId",
          label: t("official.phoneNumberId"),
          value: device.phoneNumberId,
          copyLabel: t("official.copyPhoneNumberId"),
          isMono: true,
        },
        tokenExpiry(device.tokenExpiresAt, t),
        firstWebhook(device.firstWebhookAt, t),
      ];
    case "INSTAGRAM":
      return [
        {
          key: "username",
          label: t("instagram.username"),
          value: `@${device.username}`,
        },
        {
          key: "instagramId",
          label: t("instagram.instagramId"),
          value: device.instagramId,
          copyLabel: t("instagram.copyInstagramId"),
          isMono: true,
        },
        {
          key: "api",
          label: t("instagram.api"),
          value: t(`instagram.apis.${device.api}`, {
            defaultValue: device.api,
          }),
        },
        tokenExpiry(device.tokenExpiresAt, t),
        firstWebhook(device.firstWebhookAt, t),
      ];
  }
}

const tokenExpiry = (at: string | null, t: TFunction): DeviceInfoItem => ({
  key: "tokenExpiresAt",
  label: t("official.tokenExpiresAt"),
  value: at ? formatDateTime(at) : t("official.tokenNeverExpires"),
});

const firstWebhook = (at: string | null, t: TFunction): DeviceInfoItem => ({
  key: "firstWebhookAt",
  label: t("official.firstWebhookAt"),
  value: at ? formatDateTime(at) : t("official.noWebhookYet"),
});
