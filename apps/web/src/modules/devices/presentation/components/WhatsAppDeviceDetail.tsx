import { useCallback } from "react";
import {
  Box,
  Button,
  Flex,
  Icon,
  SimpleGrid,
  Stack,
  Text,
  useDisclosure,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiLogOut,
  FiPause,
  FiSmartphone,
  FiZap,
} from "@/shared/components/icons";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { InfoRow } from "@/shared/components/ui/InfoRow";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime } from "@/shared/utils/date";
import { formatPhoneDisplay } from "@/shared/utils/phone";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { DeleteDeviceButton } from "@/modules/devices/presentation/components/DeleteDeviceButton";
import { DeviceAlerts } from "@/modules/devices/presentation/components/DeviceAlerts";
import { DeviceConnectionLogSection } from "@/modules/devices/presentation/components/DeviceConnectionLogSection";
import { DeviceSettingsSection } from "@/modules/devices/presentation/components/DeviceSettingsSection";
import { DeviceStatusBadge } from "@/modules/devices/presentation/components/DeviceStatusBadge";
import { DeviceWebhooksSection } from "@/modules/devices/presentation/components/DeviceWebhooksSection";
import { WaitingChatsSection } from "@/modules/devices/presentation/components/WaitingChatsSection";
import { FailedWebhooksSection } from "@/modules/devices/presentation/components/FailedWebhooksSection";
import { QrConnectModal } from "@/modules/devices/presentation/components/QrConnectModal";
import {
  useDisconnectDevice,
  useUnlinkDevice,
} from "@/modules/devices/presentation/hooks/useDevices";
import { mustWaitToConnect } from "@/modules/devices/presentation/utils/deviceAlerts";
import type { WhatsAppDevice } from "@/modules/devices/domain/entities/Device";

interface WhatsAppDeviceDetailProps {
  device: WhatsAppDevice;
}

/** The detail of an unofficial device: its session, what agents may do, its
 *  webhooks and its history. */
export function WhatsAppDeviceDetail({ device }: WhatsAppDeviceDetailProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const disconnectDevice = useDisconnectDevice();
  const unlinkDevice = useUnlinkDevice();
  const qrModal = useDisclosure();
  const disconnectConfirm = useConfirm();
  const unlinkConfirm = useConfirm();

  const handleConfirmDisconnect = useCallback(() => {
    disconnectConfirm.confirm(async (id) => {
      try {
        await disconnectDevice.mutateAsync(id);
        showSuccess(t("detail.disconnected"));
      } catch {
        // Error surfaced by the mutation's onError toast.
      }
    });
  }, [disconnectConfirm, disconnectDevice, showSuccess, t]);

  const handleConfirmUnlink = useCallback(() => {
    unlinkConfirm.confirm(async (id) => {
      try {
        await unlinkDevice.mutateAsync(id);
        showSuccess(t("detail.unlinked"));
      } catch {
        // Error surfaced by the mutation's onError toast.
      }
    });
  }, [unlinkConfirm, unlinkDevice, showSuccess, t]);

  // The number stays on the device after the pairing is gone.
  const isPaired = device.identifier !== null && device.status !== "LOGGED_OUT";
  // Also while it reconnects by itself: that is when one may want it to stop.
  const canDisconnect =
    device.status === "CONNECTED" ||
    (isPaired && device.status === "CONNECTING");

  return (
    <>
      <PageHeader
        icon={FiSmartphone}
        parent={{ label: t("list.title"), to: ROUTE_PATHS.devices }}
        title={device.name}
        description={t("detail.description")}
        actions={<DeviceTypeIcon type={device.type} showLabel />}
      />

      <Flex direction="column" gap={5}>
        <DeviceAlerts device={device} />

        <SectionCard>
          <Flex
            direction={{ base: "column", md: "row" }}
            justify="space-between"
            align={{ base: "stretch", md: "center" }}
            gap={4}
          >
            <SimpleGrid columns={{ base: 1, sm: 3 }} gap={5} flex="1">
              <Stack gap={1.5} align="flex-start">
                <Text textStyle="caption" color="text.muted">
                  {t("detail.statusLabel")}
                </Text>
                <Box>
                  <DeviceStatusBadge status={device.status} />
                </Box>
              </Stack>
              <InfoRow
                label={t("detail.identifier")}
                value={
                  device.identifier
                    ? formatPhoneDisplay(device.identifier)
                    : t("list.notPaired")
                }
              />
              <InfoRow
                label={t("detail.lastConnected")}
                value={
                  device.lastConnectedAt
                    ? formatDateTime(device.lastConnectedAt)
                    : t("list.neverConnected")
                }
              />
            </SimpleGrid>

            <Flex gap={2} align="center" wrap="wrap">
              {canDisconnect ? (
                <Button
                  variant="outline"
                  onClick={() => disconnectConfirm.requestConfirm(device.id)}
                >
                  <Icon>
                    <FiPause />
                  </Icon>
                  {t("detail.disconnect")}
                </Button>
              ) : (
                <Button
                  // The device is polled, so each render has a recent clock.
                  disabled={mustWaitToConnect(device, Date.now())}
                  onClick={qrModal.onOpen}
                >
                  <Icon>
                    <FiZap />
                  </Icon>
                  {t("detail.connect")}
                </Button>
              )}
              {isPaired && (
                <Button
                  variant="outline"
                  onClick={() => unlinkConfirm.requestConfirm(device.id)}
                >
                  <Icon>
                    <FiLogOut />
                  </Icon>
                  {t("detail.unlink")}
                </Button>
              )}
              <DeleteDeviceButton device={device} />
            </Flex>
          </Flex>
        </SectionCard>

        <DeviceSettingsSection device={device} />
        <FailedWebhooksSection deviceId={device.id} />
        <DeviceWebhooksSection device={device} />
        <WaitingChatsSection device={device} />
        <DeviceConnectionLogSection deviceId={device.id} />
      </Flex>

      <QrConnectModal
        isOpen={qrModal.open}
        onClose={qrModal.onClose}
        deviceId={device.id}
        isPaired={isPaired}
      />
      <ConfirmDialog
        isOpen={disconnectConfirm.isOpen}
        onClose={disconnectConfirm.cancel}
        onConfirm={handleConfirmDisconnect}
        title={t("detail.disconnectConfirm.title")}
        description={t("detail.disconnectConfirm.description")}
        confirmLabel={t("detail.disconnect")}
        isDanger={false}
        isLoading={disconnectDevice.isPending}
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
