import { memo, useCallback, useMemo, type ReactNode } from "react";
import { Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiEdit2,
  FiLink,
  FiSend,
  FiSlash,
  FiTrash2,
} from "@/shared/components/icons";
import {
  ActionMenu,
  type ActionMenuItem,
} from "@/shared/components/ui/ActionMenu";
import {
  DataTable,
  type DataTableColumn,
  type DataTableGroup,
} from "@/shared/components/ui/DataTable";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { formatDateTime } from "@/shared/utils/date";
import {
  rowMenuPlacement,
  type RowMenuPlacement,
} from "@/shared/utils/menuPlacement";
import type { Device } from "@/modules/devices/domain/entities/Device";
import { DeviceAvatar } from "@/modules/devices/presentation/components/DeviceAvatar";
import { DeviceStatusBadge } from "@/modules/devices/presentation/components/DeviceStatusBadge";
import {
  DEVICE_CAPABILITIES,
  devicePhase,
} from "@/modules/devices/presentation/utils/deviceCapabilities";
import {
  connectedSince,
  deviceHandle,
} from "@/modules/devices/presentation/utils/deviceDisplay";
import { isTokenExpiring } from "@/modules/devices/presentation/utils/deviceAlerts";
import { groupDevicesByType } from "@/modules/devices/presentation/utils/filterDevices";
import type { DevicesLayout } from "@/modules/devices/presentation/hooks/useDevicesLayout";

interface DevicesTableProps {
  devices: Device[];
  layout: DevicesLayout;
  onOpen: (device: Device) => void;
  onHover: (device: Device) => void;
  onConnect: (device: Device) => void;
  onDisconnect: (device: Device) => void;
  onTestSend: (device: Device) => void;
  onDelete: (device: Device) => void;
  /** Devices with a request on the way: their session item waits for it. */
  busyIds?: ReadonlySet<string>;
  /** Shown in place of the rows when the filters leave none. */
  empty?: ReactNode;
}

const getRowId = (device: Device) => device.id;
const EMPTY_VALUE = "—";

const EXPIRY_COLORS = {
  none: "text.muted",
  ok: "text.secondary",
  warning: "status.warning.fg",
  error: "status.error.fg",
} as const;

/** How the end of a device's token reads: a QR number has no token, and one of
 *  Meta's may never expire. Close to its end (or past it) it stands out. */
function tokenExpiry(
  device: Device,
  now: number,
): { at: string | null; never: boolean; tone: keyof typeof EXPIRY_COLORS } {
  if (device.type === "WHATSAPP") {
    return { at: null, never: false, tone: "none" };
  }
  const at = device.tokenExpiresAt;
  if (at === null) return { at, never: true, tone: "none" };
  if (Date.parse(at) <= now) return { at, never: false, tone: "error" };
  const tone = isTokenExpiring(device, now) ? "warning" : "ok";
  return { at, never: false, tone };
}

/**
 * The devices (`.tbl` of Dispositivos): who, its state, its channel, its
 * number or account and since when it is connected, in one list or split by
 * type. The menu of a row opens upward on the last rows of its run, decided by
 * the row's place (`rowMenuPlacement`), never by a measurement.
 */
export const DevicesTable = memo(function DevicesTable({
  devices,
  layout,
  onOpen,
  onHover,
  onConnect,
  onDisconnect,
  onTestSend,
  onDelete,
  busyIds,
  empty,
}: DevicesTableProps) {
  const { t } = useTranslation("devices");

  const groups = useMemo<DataTableGroup<Device>[] | undefined>(
    () =>
      layout === "grouped"
        ? groupDevicesByType(devices).map((group) => ({
            key: group.type,
            label: t(`list.group.${group.type}`),
            icon: <DeviceTypeIcon type={group.type} boxSize={3.5} />,
            rows: group.devices,
          }))
        : undefined,
    [devices, layout, t],
  );

  // Each run (the list, or each group) counts its own last rows.
  const placements = useMemo(() => {
    const runs = groups ? groups.map((group) => group.rows) : [devices];
    const byId = new Map<string, RowMenuPlacement>();
    for (const run of runs) {
      run.forEach((device, index) =>
        byId.set(device.id, rowMenuPlacement(index, run.length)),
      );
    }
    return byId;
  }, [devices, groups]);

  const columns = useMemo<DataTableColumn<Device>[]>(
    () => [
      {
        key: "device",
        header: t("list.columns.device"),
        width: "minmax(200px, 1.4fr)",
        render: (device) => (
          <Flex align="center" gap="3" minW={0}>
            <DeviceAvatar device={device} />
            <Text fontWeight="500" truncate title={device.name}>
              {device.name}
            </Text>
          </Flex>
        ),
      },
      {
        key: "status",
        header: t("list.columns.status"),
        // Fits the longest status ("Aguardando o primeiro webhook"); each
        // row is a grid of its own, so the column cannot grow to its content.
        width: "240px",
        render: (device) => (
          <Flex minW={0} overflow="hidden">
            <DeviceStatusBadge status={device.status} />
          </Flex>
        ),
      },
      {
        key: "channel",
        header: t("list.columns.channel"),
        width: "72px",
        align: "center",
        render: (device) => <DeviceTypeIcon type={device.type} />,
      },
      {
        key: "handle",
        header: t("list.columns.handle"),
        width: "minmax(180px, 1fr)",
        render: (device) => {
          const handle = deviceHandle(device);
          return (
            <Text
              textStyle="mono"
              fontSize="xs"
              color={handle ? "text.secondary" : "text.muted"}
              truncate
            >
              {handle ?? EMPTY_VALUE}
            </Text>
          );
        },
      },
      {
        key: "since",
        header: t("list.columns.since"),
        width: "160px",
        align: "end",
        render: (device) => {
          const since = connectedSince(device);
          return (
            <Text
              textStyle="numeric"
              fontSize="xs"
              color={since ? "text.secondary" : "text.muted"}
              whiteSpace="nowrap"
            >
              {since ? formatDateTime(since) : EMPTY_VALUE}
            </Text>
          );
        },
      },
      {
        key: "tokenExpiry",
        header: t("list.columns.tokenExpiry"),
        width: "150px",
        align: "end",
        render: (device) => {
          // The list is polled, so each render has a recent clock.
          const { at, never, tone } = tokenExpiry(device, Date.now());
          return (
            <Text
              textStyle="numeric"
              fontSize="xs"
              color={EXPIRY_COLORS[tone]}
              whiteSpace="nowrap"
              data-cy="device-token-expiry"
              data-tone={tone}
            >
              {at
                ? formatDateTime(at)
                : never
                  ? t("official.tokenNeverExpires")
                  : EMPTY_VALUE}
            </Text>
          );
        },
      },
    ],
    [t],
  );

  const renderRowActions = useCallback(
    (device: Device) => {
      const capabilities = DEVICE_CAPABILITIES[device.type];
      const items: ActionMenuItem[] = [
        {
          label: t("list.actions.edit"),
          icon: FiEdit2,
          onClick: () => onOpen(device),
        },
      ];
      if (capabilities.hasSession) {
        items.push(
          devicePhase(device) === "offline"
            ? {
                label: t("list.actions.connect"),
                icon: FiLink,
                onClick: () => onConnect(device),
              }
            : {
                label: t("list.actions.disconnect"),
                icon: FiSlash,
                onClick: () => onDisconnect(device),
                isDisabled: busyIds?.has(device.id),
              },
        );
      }
      // Every channel sends something: each device has its Sandbox.
      items.push({
        label: t("list.actions.sandbox"),
        icon: FiSend,
        onClick: () => onTestSend(device),
      });
      items.push({
        label: t("list.actions.delete"),
        icon: FiTrash2,
        onClick: () => onDelete(device),
        isDanger: true,
      });
      return (
        <ActionMenu
          items={items}
          triggerLabel={t("list.actions.label", { name: device.name })}
          placement={placements.get(device.id)}
        />
      );
    },
    [
      busyIds,
      onConnect,
      onDelete,
      onDisconnect,
      onOpen,
      onTestSend,
      placements,
      t,
    ],
  );

  return (
    <DataTable
      columns={columns}
      rows={devices}
      groups={groups}
      getRowId={getRowId}
      ariaLabel={t("list.title")}
      onRowClick={onOpen}
      onRowHover={onHover}
      renderRowActions={renderRowActions}
      rowHeight="64px"
      minWidth="1010px"
      empty={empty}
    />
  );
});
