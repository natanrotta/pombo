import { useCallback, useState, type ReactNode } from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { HISTORY_SYNC_DAYS } from "@pingo/shared-types";
import {
  FiDownload,
  FiLogOut,
  FiPower,
  FiTrash2,
} from "@/shared/components/icons";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { Panel } from "@/shared/components/ui/Panel";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime } from "@/shared/utils/date";
import { DeleteDeviceButton } from "@/modules/devices/presentation/components/DeleteDeviceButton";
import { DeviceStatusBadge } from "@/modules/devices/presentation/components/DeviceStatusBadge";
import { ToneTile, type Tone } from "@/shared/components/ui/ToneTile";
import { WhatsAppPairingPanel } from "@/modules/devices/presentation/components/WhatsAppPairingPanel";
import {
  useDisconnectDevice,
  useUnlinkDevice,
} from "@/modules/devices/presentation/hooks/useDevices";
import {
  useDeviceHistorySync,
  useStartHistorySync,
} from "@/modules/devices/presentation/hooks/useHistorySyncs";
import { mustWaitToConnect } from "@/modules/devices/presentation/utils/deviceAlerts";
import {
  devicePhase,
  type DevicePhase,
} from "@/modules/devices/presentation/utils/deviceCapabilities";
import {
  connectedSince,
  isPaired,
} from "@/modules/devices/presentation/utils/deviceDisplay";
import type {
  Device,
  MetaDevice,
  WhatsAppDevice,
} from "@/modules/devices/domain/entities/Device";

const PHASE_TONE: Record<DevicePhase, Tone> = {
  online: "success",
  pending: "info",
  offline: "error",
};

interface DeviceConnectionPanelProps {
  device: Device;
}

/**
 * Conexão: the state of the device and what can be done about it. A WhatsApp
 * number connects (with the QR Code, inline), disconnects (the new state shows
 * once the API confirms it) and unlinks; Meta's devices have no session, so
 * they only say their state. Every device can be deleted here.
 */
export function DeviceConnectionPanel({ device }: DeviceConnectionPanelProps) {
  const { t } = useTranslation("devices");
  return (
    <Panel title={t("detail.connection.title")} data-cy="device-connection">
      <Box>
        {device.type === "WHATSAPP" ? (
          <WhatsAppConnection device={device} />
        ) : (
          <MetaConnection device={device} />
        )}
        <PanelRow
          tile={<ToneTile icon={FiTrash2} tone="error" />}
          title={t("detail.deleteRow.title")}
          description={t("detail.deleteRow.description")}
          action={<DeleteDeviceButton device={device} />}
        />
      </Box>
    </Panel>
  );
}

function WhatsAppConnection({ device }: { device: WhatsAppDevice }) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const disconnectDevice = useDisconnectDevice();
  const unlinkDevice = useUnlinkDevice();
  const unlinkConfirm = useConfirm();
  const [isPairing, setIsPairing] = useState(false);
  const closePairing = useCallback(() => setIsPairing(false), []);

  const phase = devicePhase(device);
  const hasPairing = isPaired(device);
  // Also while it reconnects by itself: that is when one may want it to stop.
  const canDisconnect =
    device.status === "CONNECTED" ||
    (hasPairing && device.status === "CONNECTING");
  const since = connectedSince(device);
  // The session took over (the phone read the code, or the saved pairing came
  // back): the pairing block is done. Closed here, it cannot come back and
  // connect again after a later Desconectar.
  if (isPairing && canDisconnect) setIsPairing(false);

  const handleDisconnect = () =>
    disconnectDevice.mutate(device.id, {
      onSuccess: () =>
        showSuccess(t("list.disconnected", { name: device.name })),
    });

  const handleConfirmUnlink = () =>
    unlinkConfirm.confirm(async (id) => {
      try {
        await unlinkDevice.mutateAsync(id);
        showSuccess(t("detail.unlinked"));
      } catch {
        // Error surfaced by the mutation's onError toast.
      }
    });

  const description =
    phase === "online"
      ? [
          since &&
            t("detail.connection.whatsapp.since", {
              date: formatDateTime(since),
            }),
          t("detail.connection.whatsapp.disconnectHint"),
        ]
          .filter(Boolean)
          .join(" ")
      : phase === "pending"
        ? t("detail.connection.whatsapp.pending")
        : t(
            hasPairing
              ? "detail.connection.whatsapp.offlinePaired"
              : "detail.connection.whatsapp.offline",
          );

  return (
    <>
      <PanelRow
        tile={<ToneTile icon={FiPower} tone={PHASE_TONE[phase]} />}
        title={t(`detail.connection.whatsapp.title.${phase}`)}
        badge={<DeviceStatusBadge status={device.status} />}
        description={description}
        action={
          canDisconnect ? (
            <Button
              variant="outline"
              size="sm"
              loading={disconnectDevice.isPending}
              onClick={handleDisconnect}
            >
              {t("detail.disconnect")}
            </Button>
          ) : isPairing ? null : (
            <Button
              size="sm"
              // The device is polled, so each render has a recent clock.
              disabled={mustWaitToConnect(device, Date.now())}
              onClick={() => setIsPairing(true)}
            >
              {t("detail.connect")}
            </Button>
          )
        }
      />
      {isPairing ? (
        <WhatsAppPairingPanel
          deviceId={device.id}
          isPaired={hasPairing}
          onClose={closePairing}
        />
      ) : null}
      {device.status === "CONNECTED" ? (
        <HistorySyncRow deviceId={device.id} />
      ) : null}
      {hasPairing ? (
        <PanelRow
          tile={<ToneTile icon={FiLogOut} tone="neutral" />}
          title={t("detail.unlink")}
          description={t("detail.unlinkRow.description")}
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => unlinkConfirm.requestConfirm(device.id)}
            >
              {t("detail.unlink")}
            </Button>
          }
        />
      ) : null}
      <ConfirmDialog
        isOpen={unlinkConfirm.isOpen}
        onClose={unlinkConfirm.cancel}
        onConfirm={handleConfirmUnlink}
        title={t("detail.unlinkConfirm.title")}
        description={t("detail.unlinkConfirm.description")}
        confirmLabel={t("detail.unlink")}
        isLoading={unlinkDevice.isPending}
      />
    </>
  );
}

/** "Sincronizar agora": imports the last 90 days of the connected number,
 *  after a confirm. Its progress shows in the widget of the app shell. */
function HistorySyncRow({ deviceId }: { deviceId: string }) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const active = useDeviceHistorySync(deviceId);
  const startSync = useStartHistorySync();
  const syncConfirm = useConfirm();

  const handleConfirm = () =>
    syncConfirm.confirm(async (id) => {
      try {
        await startSync.mutateAsync(id);
        showSuccess(t("detail.historySync.started"));
      } catch {
        // Error surfaced by the mutation's onError toast.
      }
    });

  return (
    <>
      <PanelRow
        tile={<ToneTile icon={FiDownload} tone="info" />}
        title={t("detail.historySync.title")}
        description={
          active
            ? t("detail.historySync.running")
            : t("detail.historySync.description", { days: HISTORY_SYNC_DAYS })
        }
        action={
          <Button
            variant="outline"
            size="sm"
            disabled={active !== null}
            loading={startSync.isPending}
            onClick={() => syncConfirm.requestConfirm(deviceId)}
            data-cy="history-sync-start"
          >
            {t("detail.historySync.action")}
          </Button>
        }
      />
      <ConfirmDialog
        isOpen={syncConfirm.isOpen}
        onClose={syncConfirm.cancel}
        onConfirm={handleConfirm}
        title={t("detail.historySync.confirm.title")}
        description={t("detail.historySync.confirm.description", {
          days: HISTORY_SYNC_DAYS,
        })}
        confirmLabel={t("detail.historySync.confirm.confirm")}
        isLoading={startSync.isPending}
        isDanger={false}
      />
    </>
  );
}

function MetaConnection({ device }: { device: MetaDevice }) {
  const { t } = useTranslation("devices");
  const phase = devicePhase(device);
  const since = connectedSince(device);

  const description =
    phase === "online"
      ? since
        ? t("detail.connection.meta.since", { date: formatDateTime(since) })
        : ""
      : phase === "pending"
        ? t("detail.connection.meta.pending")
        : t(`detail.connection.meta.offline.${device.status}`, {
            defaultValue: "",
          });

  return (
    <PanelRow
      tile={<ToneTile icon={FiPower} tone={PHASE_TONE[phase]} />}
      title={t(`detail.connection.meta.title.${phase}`)}
      badge={<DeviceStatusBadge status={device.status} />}
      description={description}
    />
  );
}

interface PanelRowProps {
  tile: ReactNode;
  title: string;
  badge?: ReactNode;
  description: string;
  action?: ReactNode;
}

/** A row of the panel: tile, title (and pill) over a line, action at the end.
 *  Rows after the first are split by a hairline. */
function PanelRow({ tile, title, badge, description, action }: PanelRowProps) {
  return (
    <Flex
      align="center"
      gap="3.5"
      px="4"
      py="3.5"
      wrap={{ base: "wrap", sm: "nowrap" }}
      _notFirst={{ borderTopWidth: "1px", borderColor: "border.subtle" }}
    >
      {tile}
      <Box flex="1" minW="180px" lineHeight="1.4">
        <Flex align="center" gap="2" wrap="wrap">
          <Text fontSize="sm" fontWeight="600" color="text.primary">
            {title}
          </Text>
          {badge}
        </Flex>
        {description ? (
          <Text fontSize="xs" color="text.muted">
            {description}
          </Text>
        ) : null}
      </Box>
      {action}
    </Flex>
  );
}
