import { useEffect, useRef, useState } from "react";
import {
  Button,
  Flex,
  Icon,
  Image,
  Skeleton,
  Spinner,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiAlertTriangle, FiSlash } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { useNotify } from "@/shared/hooks/useNotify";
import { PairingCodePanel } from "@/modules/devices/presentation/components/PairingCodePanel";
import { useQrPairing } from "@/modules/devices/presentation/hooks/useQrPairing";

interface WhatsAppPairingPanelProps {
  deviceId: string;
  /** A paired number reconnects by itself: there is nothing to scan. */
  isPaired: boolean;
  /** Closes the block: on "Fechar", and once the device is connected. */
  onClose: () => void;
}

/**
 * The QR Code inside the Conexão panel. While mounted it connects the session
 * and polls its status and code (`useQrPairing`): WhatsApp renews the code
 * every 20 s, and the poll shows the new one as it comes. The poll stops when
 * the device connects (the block then closes), when the pairing ends, and when
 * the block leaves the screen (another tab, another page). A number can also
 * be paired with a code typed on the phone.
 */
export function WhatsAppPairingPanel({
  deviceId,
  isPaired,
  onClose,
}: WhatsAppPairingPanelProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const { state, qrDataUrl, retry, checkNow } = useQrPairing(deviceId, true);
  const [usesCode, setUsesCode] = useState(false);
  const closedRef = useRef(false);

  useEffect(() => {
    if (state !== "connected" || closedRef.current) return;
    closedRef.current = true;
    showSuccess(t("qr.connected"));
    onClose();
  }, [state, showSuccess, t, onClose]);

  return (
    <Flex
      data-cy="device-pairing"
      direction="column"
      gap="4"
      px="4"
      py="5"
      borderTopWidth="1px"
      borderColor="border.subtle"
      bg="bg.sunken"
      aria-live="polite"
    >
      {state === "gatewayDisabled" ? (
        <EmptyState
          icon={FiSlash}
          title={t("qr.gatewayDisabled.title")}
          description={t("qr.gatewayDisabled.description")}
          size="sm"
        />
      ) : state === "failed" || state === "stopped" ? (
        <Flex align="center" gap="3" wrap="wrap">
          <Icon color="status.error.fg" boxSize="5" aria-hidden>
            <FiAlertTriangle />
          </Icon>
          <Text flex="1" minW="200px" fontSize="sm" color="text.secondary">
            {t(state === "stopped" ? "qr.stopped" : "qr.error")}
          </Text>
          <Button size="sm" onClick={retry}>
            {t("qr.retry")}
          </Button>
        </Flex>
      ) : usesCode ? (
        <Stack gap="3" maxW="420px">
          <PairingCodePanel deviceId={deviceId} />
          <Button
            alignSelf="flex-start"
            variant="ghost"
            size="sm"
            onClick={() => setUsesCode(false)}
          >
            {t("qr.useQr")}
          </Button>
        </Stack>
      ) : (
        <Flex
          gap={{ base: "4", sm: "7" }}
          align={{ base: "flex-start", sm: "center" }}
          direction={{ base: "column", sm: "row" }}
        >
          {qrDataUrl ? (
            <Image
              src={qrDataUrl}
              alt={t("qr.alt")}
              boxSize="144px"
              flexShrink={0}
              borderRadius="xl"
              borderWidth="1px"
              borderColor="border.default"
              boxShadow="shadow.lg"
            />
          ) : (
            <Skeleton boxSize="144px" flexShrink={0} borderRadius="xl" />
          )}
          <Stack gap="2.5" flex="1" minW={0}>
            <Text textStyle="title" color="text.primary">
              {t(
                qrDataUrl || !isPaired
                  ? "detail.pairing.title"
                  : "qr.reconnecting",
              )}
            </Text>
            <Text fontSize="sm" color="text.secondary">
              {t("detail.pairing.steps")}
            </Text>
            <Flex align="center" gap="2.5" wrap="wrap" mt="1">
              <Button
                size="sm"
                onClick={checkNow}
                disabled={state !== "waiting"}
              >
                {t("qr.pair.scanned")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={state !== "waiting"}
                onClick={() => setUsesCode(true)}
              >
                {t("qr.useCode")}
              </Button>
              <Flex align="center" gap="1.5" color="text.muted" fontSize="xs">
                <Spinner size="xs" aria-hidden />
                <Text>{t("detail.pairing.renews")}</Text>
              </Flex>
            </Flex>
          </Stack>
        </Flex>
      )}
      <Button alignSelf="flex-end" size="xs" variant="ghost" onClick={onClose}>
        {t("qr.close")}
      </Button>
    </Flex>
  );
}
