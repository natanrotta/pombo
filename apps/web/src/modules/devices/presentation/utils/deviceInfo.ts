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
  /** A second, quieter line under the value (the host of an API). */
  hint?: string;
  /** The card it goes in: who the device is, or the account behind it. */
  group: "identity" | "account";
}

/** The host each Instagram API answers on: a name, not a phrase. */
const INSTAGRAM_API_HOSTS: Record<string, string> = {
  FACEBOOK: "graph.facebook.com",
  INSTAGRAM: "graph.instagram.com",
};

/** The read-only data of a device, in the order of the overview: who it is
 *  (Identificação), then the account behind it. The token and the first
 *  webhook are told by the credentials and the session cards. `t` is the
 *  `devices` namespace. */
export function deviceInfo(device: Device, t: TFunction): DeviceInfoItem[] {
  return [...channelInfo(device, t), ...profileInfo(device, t)];
}

/** What the provider shows of the device itself, once it was read. */
function profileInfo(device: Device, t: TFunction): DeviceInfoItem[] {
  const { name, about } = device.profile;
  return [
    ...(name
      ? [
          {
            key: "profileName",
            label: t("detail.profile.name"),
            value: name,
            group: "account" as const,
          },
        ]
      : []),
    ...(about
      ? [
          {
            key: "profileAbout",
            label: t("detail.profile.about"),
            value: about,
            group: "account" as const,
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
          group: "identity",
          label: t("detail.identifier"),
          value: device.identifier
            ? formatPhoneDisplay(device.identifier)
            : t("list.notPaired"),
          isMono: device.identifier !== null,
        },
        {
          key: "connection",
          group: "account",
          label: t("detail.connectionMethod"),
          value: t("detail.qrCode"),
        },
        {
          key: "lastConnected",
          group: "account",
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
          group: "identity",
          label: t("detail.identifier"),
          value: device.displayPhoneNumber,
          isMono: true,
        },
        {
          key: "verifiedName",
          group: "account",
          label: t("official.verifiedName"),
          value: device.verifiedName ?? "—",
        },
        {
          key: "quality",
          group: "account",
          label: t("official.quality"),
          value: device.qualityRating
            ? t(`official.qualityRating.${device.qualityRating}`, {
                defaultValue: device.qualityRating,
              })
            : "—",
        },
        {
          key: "wabaId",
          group: "account",
          label: t("official.wabaId"),
          value: device.wabaId,
          copyLabel: t("official.copyWabaId"),
          isMono: true,
        },
        {
          key: "phoneNumberId",
          group: "account",
          label: t("official.phoneNumberId"),
          value: device.phoneNumberId,
          copyLabel: t("official.copyPhoneNumberId"),
          isMono: true,
        },
      ];
    case "INSTAGRAM":
      return [
        {
          key: "username",
          group: "identity",
          label: t("instagram.username"),
          value: `@${device.username}`,
        },
        {
          key: "instagramId",
          group: "account",
          label: t("instagram.instagramId"),
          value: device.instagramId,
          copyLabel: t("instagram.copyInstagramId"),
          isMono: true,
        },
        {
          key: "api",
          group: "account",
          label: t("instagram.api"),
          value: t(`instagram.apiNames.${device.api}`, {
            defaultValue: device.api,
          }),
          hint: INSTAGRAM_API_HOSTS[device.api],
        },
      ];
  }
}
