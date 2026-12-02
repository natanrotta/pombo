import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { formatShortDate } from "@/shared/utils/date";
import { formatPhoneDisplay } from "@/shared/utils/phone";
import type {
  Device,
  MetaDevice,
  WhatsAppDevice,
} from "@/modules/devices/domain/entities/Device";
import { devicePhase } from "@/modules/devices/presentation/utils/deviceCapabilities";

interface DeviceSummary {
  /** The number, or "not paired yet". */
  subtitle: string;
  /** The one piece of metadata the card/row footer shows. */
  meta: string;
  /** What clicking the device does, from its current state. */
  hoverAction: string;
  /** A device that works is live: it breathes and rests on a green edge. */
  isLive: boolean;
}

type Translate = (key: string, options?: Record<string, string>) => string;

function summarizeWhatsApp(
  device: WhatsAppDevice,
  t: Translate,
): DeviceSummary {
  const phase = devicePhase(device);
  const lastConnected = device.lastConnectedAt
    ? formatShortDate(device.lastConnectedAt)
    : null;

  const meta =
    phase === "pending"
      ? t("list.meta.created", { date: formatShortDate(device.createdAt) })
      : phase === "online"
        ? t("list.meta.since", { date: lastConnected ?? "—" })
        : lastConnected
          ? t("list.meta.left", { date: lastConnected })
          : t("list.neverConnected");

  return {
    subtitle: device.identifier
      ? formatPhoneDisplay(device.identifier)
      : t("list.notPaired"),
    meta,
    hoverAction:
      phase === "pending"
        ? t("list.action.qr")
        : phase === "online"
          ? t("list.action.open")
          : t("list.action.reconnect"),
    isLive: phase === "online",
  };
}

function summarizeMeta(device: MetaDevice, t: Translate): DeviceSummary {
  const phase = devicePhase(device);
  return {
    subtitle:
      device.type === "INSTAGRAM"
        ? `@${device.username}`
        : device.displayPhoneNumber,
    meta:
      phase === "online"
        ? t("list.meta.since", {
            date: formatShortDate(device.statusChangedAt),
          })
        : t("list.meta.created", { date: formatShortDate(device.createdAt) }),
    hoverAction: t(phase === "online" ? "list.action.open" : "list.action.fix"),
    isLive: phase === "online",
  };
}

/**
 * The same device, described the same way in the card and in the row — what
 * the two list views share besides the status badge.
 */
export function useDeviceSummary(device: Device): DeviceSummary {
  const { t } = useTranslation("devices");

  return useMemo(
    () =>
      device.type === "WHATSAPP"
        ? summarizeWhatsApp(device, t)
        : summarizeMeta(device, t),
    [device, t],
  );
}
