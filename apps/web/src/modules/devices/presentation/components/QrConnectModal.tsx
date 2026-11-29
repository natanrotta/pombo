import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Flex, Icon, Image, Skeleton, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import QRCode from "qrcode";
import { ErrorCodes } from "@pingo/shared-types";
import { FiAlertTriangle, FiSlash } from "@/shared/components/icons";
import { AppModal } from "@/shared/components/ui/AppModal";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { useNotify } from "@/shared/hooks/useNotify";
import { AppError } from "@/core/errors/AppError";
import { PairingCodePanel } from "@/modules/devices/presentation/components/PairingCodePanel";
import {
  useConnectDevice,
  useDeviceQr,
  useRefreshDevice,
} from "@/modules/devices/presentation/hooks/useDevices";
import type { DeviceStatus } from "@/modules/devices/domain/entities/Device";

/** While the session is in one of these, the modal has something to wait for. */
const IN_PROGRESS = new Set<DeviceStatus>([
  "CONNECTING",
  "QR_PENDING",
  "CONNECTED",
]);

interface QrConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  deviceId: string;
  /** A paired number reconnects by itself: there is nothing to scan. */
  isPaired: boolean;
}

/**
 * Connects the device: fires `connect` once, then polls the session while open.
 * A new number is paired with the QR or with a code; a paired one only waits.
 * It closes itself when the device reports CONNECTED. A failed connect or a
 * pairing that ended (expired, refused) offers a retry.
 */
export function QrConnectModal({
  isOpen,
  onClose,
  deviceId,
  isPaired,
}: QrConnectModalProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const refreshDevice = useRefreshDevice();
  const { mutate: connectMutate } = useConnectDevice();

  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [usesCode, setUsesCode] = useState(false);
  // `started` only after the API accepted the connect: before it, the status is
  // still the old one and would look like a pairing that ended.
  // `gatewayDisabled`: WhatsApp is switched off here, so there is no retry.
  const [phase, setPhase] = useState<
    "starting" | "started" | "failed" | "gatewayDisabled"
  >("starting");
  const [attempt, setAttempt] = useState(0);
  const connectStartedRef = useRef(false);
  const connectedRef = useRef(false);

  const qrQuery = useDeviceQr(deviceId, isOpen && phase === "started", attempt);
  const status = phase === "started" ? qrQuery.data?.status : undefined;
  const hasStopped = status !== undefined && !IN_PROGRESS.has(status);

  const startConnect = useCallback(() => {
    setPhase("starting");
    setAttempt((current) => current + 1);
    connectStartedRef.current = true;
    connectMutate(deviceId, {
      onSuccess: () => setPhase("started"),
      // The hook's onError already toasts.
      onError: (error) => {
        const gatewayDisabled =
          error instanceof AppError &&
          error.code === ErrorCodes.WA_GATEWAY_DISABLED;
        setPhase(gatewayDisabled ? "gatewayDisabled" : "failed");
      },
    });
  }, [connectMutate, deviceId]);

  // Fire the connect exactly once when the modal opens; reset on close.
  useEffect(() => {
    if (!isOpen) {
      connectStartedRef.current = false;
      connectedRef.current = false;
      setQrDataUrl(null);
      setUsesCode(false);
      setPhase("starting");
      return;
    }
    if (connectStartedRef.current) return;
    startConnect();
  }, [isOpen, startConnect]);

  // Whatever happened here, the page behind shows the result.
  useEffect(() => {
    if (hasStopped) refreshDevice(deviceId);
  }, [hasStopped, deviceId, refreshDevice]);

  // Render the live QR string to a data URL whenever it rotates.
  const qr = qrQuery.data?.qr ?? null;
  useEffect(() => {
    if (!qr) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(qr, { width: 240, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [qr]);

  // On CONNECTED: refresh caches, toast, close — exactly once.
  useEffect(() => {
    if (status !== "CONNECTED" || connectedRef.current) return;
    connectedRef.current = true;
    showSuccess(t("qr.connected"));
    refreshDevice(deviceId);
    onClose();
  }, [status, deviceId, showSuccess, t, refreshDevice, onClose]);

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={t("qr.title")}
      onCancelAction={onClose}
      cancelActionLabel={t("qr.close")}
    >
      <Flex direction="column" align="center" gap={4} py={2}>
        {phase === "gatewayDisabled" ? (
          <EmptyState
            icon={FiSlash}
            title={t("qr.gatewayDisabled.title")}
            description={t("qr.gatewayDisabled.description")}
            size="sm"
          />
        ) : phase === "failed" || qrQuery.isError || hasStopped ? (
          <Flex direction="column" align="center" gap={3} py={4}>
            <Icon color="status.error.fg" boxSize={8}>
              <FiAlertTriangle />
            </Icon>
            <Text fontSize="sm" color="text.secondary" textAlign="center">
              {t(hasStopped ? "qr.stopped" : "qr.error")}
            </Text>
            <Button onClick={startConnect}>{t("qr.retry")}</Button>
          </Flex>
        ) : usesCode ? (
          <>
            <PairingCodePanel deviceId={deviceId} />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setUsesCode(false)}
            >
              {t("qr.useQr")}
            </Button>
          </>
        ) : (
          <>
            {qrDataUrl ? (
              <Image
                src={qrDataUrl}
                alt={t("qr.alt")}
                boxSize="240px"
                borderRadius="md"
              />
            ) : (
              <Skeleton boxSize="240px" borderRadius="md" />
            )}
            <Text fontSize="sm" color="text.secondary" textAlign="center">
              {qrDataUrl
                ? t("qr.scan")
                : t(isPaired ? "qr.reconnecting" : "qr.waiting")}
            </Text>
            {(qrDataUrl || !isPaired) && (
              <Button
                variant="ghost"
                size="sm"
                disabled={phase !== "started"}
                onClick={() => setUsesCode(true)}
              >
                {t("qr.useCode")}
              </Button>
            )}
          </>
        )}
      </Flex>
    </AppModal>
  );
}
