import { useCallback, useState, type ReactNode } from "react";
import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { HISTORY_SYNC_DAYS } from "@pingo/shared-types";
import { FiPower } from "@/shared/components/icons";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { Panel } from "@/shared/components/ui/Panel";
import { ToneTile, type Tone } from "@/shared/components/ui/ToneTile";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime } from "@/shared/utils/date";
import { DeleteDeviceButton } from "@/modules/devices/presentation/components/DeleteDeviceButton";
import { DeviceDetailRows } from "@/modules/devices/presentation/components/DeviceDetailRows";
import { DeviceProfileRefreshButton } from "@/modules/devices/presentation/components/DeviceProfileRefreshButton";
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
 * The session card, on the right of the overview: the state of the device,
 * since when, and what can be done about it. A WhatsApp number connects (with
 * the QR Code, inline) and disconnects (the new state shows once the API
 * confirms it); Meta's devices have no session, so they only say their state.
 * The profile read and, on a connected number, the history import close it.
 */
export function DeviceConnectionPanel({ device }: DeviceConnectionPanelProps) {
  const { t } = useTranslation("devices");
  const phase = devicePhase(device);
  const kind = device.type === "WHATSAPP" ? "whatsapp" : "meta";
  return (
    <Panel
      icon={<ToneTile icon={FiPower} tone={PHASE_TONE[phase]} />}
      title={t(`detail.connection.${kind}.title.${phase}`)}
      description={t("detail.session.subtitle")}
      data-cy="device-connection"
    >
      {device.type === "WHATSAPP" ? (
        <WhatsAppSession device={device} />
      ) : (
        <MetaSession device={device} />
      )}
      <Stack p="4" borderTopWidth="1px" borderColor="border.subtle">
        <DeviceProfileRefreshButton device={device} />
      </Stack>
    </Panel>
  );
}

function WhatsAppSession({ device }: { device: WhatsAppDevice }) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const disconnectDevice = useDisconnectDevice();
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

  const hint = canDisconnect
    ? t("detail.session.disconnectHint")
    : phase === "pending"
      ? t("detail.connection.whatsapp.pending")
      : t(
          hasPairing
            ? "detail.connection.whatsapp.offlinePaired"
            : "detail.connection.whatsapp.offline",
        );

  return (
    <>
      {since ? (
        <DeviceDetailRows
          rows={[
            {
              key: "since",
              label: t("detail.session.since.WHATSAPP"),
              value: formatDateTime(since),
            },
          ]}
        />
      ) : null}
      <SessionAction
        hint={hint}
        action={
          canDisconnect ? (
            <Button
              variant="outline"
              w="full"
              loading={disconnectDevice.isPending}
              onClick={handleDisconnect}
            >
              {t("detail.disconnect")}
            </Button>
          ) : isPairing ? null : (
            <Button
              w="full"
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
        <Box borderTopWidth="1px" borderColor="border.subtle">
          <WhatsAppPairingPanel
            deviceId={device.id}
            isPaired={hasPairing}
            onClose={closePairing}
          />
        </Box>
      ) : null}
      {device.status === "CONNECTED" ? (
        <HistorySync deviceId={device.id} />
      ) : null}
    </>
  );
}

function MetaSession({ device }: { device: MetaDevice }) {
  const { t } = useTranslation("devices");
  const phase = devicePhase(device);
  const since = connectedSince(device);
  const hint =
    phase === "pending"
      ? t("detail.connection.meta.pending")
      : phase === "offline"
        ? t(`detail.connection.meta.offline.${device.status}`, {
            defaultValue: "",
          })
        : "";

  return (
    <>
      <DeviceDetailRows
        rows={[
          ...(since
            ? [
                {
                  key: "since",
                  label: t("detail.session.since.META"),
                  value: formatDateTime(since),
                },
              ]
            : []),
          {
            key: "firstWebhook",
            label: t("official.firstWebhookAt"),
            value: device.firstWebhookAt
              ? formatDateTime(device.firstWebhookAt)
              : t("official.noWebhookYet"),
          },
        ]}
      />
      {hint ? <SessionAction hint={hint} /> : null}
    </>
  );
}

/** The card's main button, full width, over a line on what it does. */
function SessionAction({ action, hint }: { action?: ReactNode; hint: string }) {
  return (
    <Stack
      gap="2.5"
      px="4"
      py="4"
      borderTopWidth="1px"
      borderColor="border.subtle"
    >
      {action}
      <Text fontSize="xs" color="text.muted" lineHeight="1.5">
        {hint}
      </Text>
    </Stack>
  );
}

/** "Sincronizar agora": imports the last 90 days of the connected number,
 *  after a confirm. Its progress shows in the widget of the app shell. */
function HistorySync({ deviceId }: { deviceId: string }) {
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
      <DangerRow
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

/**
 * Zona de perigo: what cannot be undone from here. A paired WhatsApp number
 * unlinks (after a confirm); every device can be deleted.
 */
export function DeviceDangerZone({ device }: DeviceConnectionPanelProps) {
  const { t } = useTranslation("devices");
  return (
    <Panel
      borderColor="status.error.border"
      data-cy="device-danger"
      aria-labelledby="device-danger-title"
    >
      <Text
        id="device-danger-title"
        as="h2"
        textStyle="sectionTitle"
        color="status.error.fg"
        px="4"
        py="3"
        borderBottomWidth="1px"
        borderColor="border.subtle"
      >
        {t("detail.danger")}
      </Text>
      {device.type === "WHATSAPP" && isPaired(device) ? (
        <UnlinkRow device={device} />
      ) : null}
      <DangerRow
        title={t("detail.deleteRow.title")}
        description={t("detail.deleteRow.description")}
        action={<DeleteDeviceButton device={device} />}
      />
    </Panel>
  );
}

function UnlinkRow({ device }: { device: WhatsAppDevice }) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const unlinkDevice = useUnlinkDevice();
  const unlinkConfirm = useConfirm();

  const handleConfirmUnlink = () =>
    unlinkConfirm.confirm(async (id) => {
      try {
        await unlinkDevice.mutateAsync(id);
        showSuccess(t("detail.unlinked"));
      } catch {
        // Error surfaced by the mutation's onError toast.
      }
    });

  return (
    <>
      <DangerRow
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

interface DangerRowProps {
  title: string;
  description: string;
  action: ReactNode;
}

/** A titled line with its action at the end, split from the one above by a
 *  hairline. */
function DangerRow({ title, description, action }: DangerRowProps) {
  return (
    <Flex
      align="center"
      gap="3"
      px="4"
      py="3"
      borderTopWidth="1px"
      borderColor="border.subtle"
      _first={{ borderTopWidth: 0 }}
    >
      <Box flex="1" minW={0} lineHeight="1.4">
        <Text fontSize="sm" fontWeight="600" color="text.primary">
          {title}
        </Text>
        <Text fontSize="xs" color="text.muted">
          {description}
        </Text>
      </Box>
      {action}
    </Flex>
  );
}
