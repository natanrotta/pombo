import { useEffect, useRef, useState } from "react";
import { Button, Flex, Icon, Image, Skeleton, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiAlertTriangle, FiSlash } from "@/shared/components/icons";
import { AppModal } from "@/shared/components/ui/AppModal";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { useNotify } from "@/shared/hooks/useNotify";
import { PairingCodePanel } from "@/modules/devices/presentation/components/PairingCodePanel";
import { useQrPairing } from "@/modules/devices/presentation/hooks/useQrPairing";

interface QrConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  deviceId: string;
  /** A paired number reconnects by itself: there is nothing to scan. */
  isPaired: boolean;
}

/**
 * Connects the device while open (`useQrPairing`). A new number is paired with
 * the QR or with a code; a paired one only waits. It closes itself when the
 * device reports CONNECTED. A failed connect or a pairing that ended (expired,
 * refused) offers a retry.
 */
export function QrConnectModal({
  isOpen,
  onClose,
  deviceId,
  isPaired,
}: QrConnectModalProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const { state, qrDataUrl, retry } = useQrPairing(deviceId, isOpen);
  const [usesCode, setUsesCode] = useState(false);
  const closedOnConnectRef = useRef(false);

  useEffect(() => {
    if (isOpen) return;
    closedOnConnectRef.current = false;
    setUsesCode(false);
  }, [isOpen]);

  // On CONNECTED: toast and close, exactly once per opening.
  useEffect(() => {
    if (state !== "connected" || closedOnConnectRef.current) return;
    closedOnConnectRef.current = true;
    showSuccess(t("qr.connected"));
    onClose();
  }, [state, showSuccess, t, onClose]);

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={t("qr.title")}
      onCancelAction={onClose}
      cancelActionLabel={t("qr.close")}
    >
      <Flex direction="column" align="center" gap={4} py={2}>
        {state === "gatewayDisabled" ? (
          <EmptyState
            icon={FiSlash}
            title={t("qr.gatewayDisabled.title")}
            description={t("qr.gatewayDisabled.description")}
            size="sm"
          />
        ) : state === "failed" || state === "stopped" ? (
          <Flex direction="column" align="center" gap={3} py={4}>
            <Icon color="status.error.fg" boxSize={8}>
              <FiAlertTriangle />
            </Icon>
            <Text fontSize="sm" color="text.secondary" textAlign="center">
              {t(state === "stopped" ? "qr.stopped" : "qr.error")}
            </Text>
            <Button onClick={retry}>{t("qr.retry")}</Button>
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
                disabled={state !== "waiting"}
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
