import {
  Box,
  Button,
  chakra,
  Flex,
  Icon,
  Image,
  Skeleton,
  Spinner,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiAlertTriangle,
  FiCheckCircle,
  FiSlash,
} from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { WebhookSecretReveal } from "@/modules/devices/presentation/components/WebhookSecretReveal";
import type { QrPairingState } from "@/modules/devices/presentation/hooks/useQrPairing";

const STEPS = ["qr.pair.step1", "qr.pair.step2", "qr.pair.step3"] as const;

interface QrPairingStepProps {
  state: QrPairingState;
  qrDataUrl: string | null;
  /** The new device's webhook secret: this is the only time it shows. */
  secret: string;
  onRetry: () => void;
}

/**
 * The last step of a new WhatsApp (`.qr-step`): the code to read with the
 * phone, how to reach the reader, and the status as it changes (polled by
 * `useQrPairing`). The webhook secret sits under it from the moment it exists.
 */
export function QrPairingStep({
  state,
  qrDataUrl,
  secret,
  onRetry,
}: QrPairingStepProps) {
  const { t } = useTranslation("devices");

  return (
    <Stack gap="6">
      <Box aria-live="polite">
        {state === "gatewayDisabled" ? (
          <EmptyState
            icon={FiSlash}
            title={t("qr.gatewayDisabled.title")}
            description={t("qr.gatewayDisabled.description")}
            size="sm"
          />
        ) : state === "failed" || state === "stopped" ? (
          <Flex direction="column" align="center" gap="3" py="4">
            <Icon color="status.error.fg" boxSize="8" aria-hidden>
              <FiAlertTriangle />
            </Icon>
            <Text fontSize="sm" color="text.secondary" textAlign="center">
              {t(state === "stopped" ? "qr.stopped" : "qr.error")}
            </Text>
            <Button size="sm" onClick={onRetry}>
              {t("qr.retry")}
            </Button>
          </Flex>
        ) : state === "connected" ? (
          <Flex
            direction="column"
            align="center"
            gap="2"
            py="4"
            textAlign="center"
            data-cy="qr-connected"
          >
            <Icon color="status.success.fg" boxSize="8" aria-hidden>
              <FiCheckCircle />
            </Icon>
            <Text textStyle="label" color="text.primary">
              {t("qr.pair.connectedTitle")}
            </Text>
            <Text fontSize="sm" color="text.secondary">
              {t("qr.pair.connectedDescription")}
            </Text>
          </Flex>
        ) : (
          <Flex
            gap="5"
            align={{ base: "center", sm: "flex-start" }}
            direction={{ base: "column", sm: "row" }}
          >
            {qrDataUrl ? (
              <Image
                src={qrDataUrl}
                alt={t("qr.alt")}
                boxSize="156px"
                flexShrink={0}
                borderRadius="md"
                borderWidth="1px"
                borderColor="border.subtle"
              />
            ) : (
              <Skeleton boxSize="156px" flexShrink={0} borderRadius="md" />
            )}
            <Stack gap="4" flex="1" minW={0}>
              <chakra.ol
                aria-label={t("qr.pair.stepsLabel")}
                display="flex"
                flexDirection="column"
                gap="2.5"
                listStyleType="none"
                m="0"
                p="0"
              >
                {STEPS.map((step, index) => (
                  <chakra.li
                    key={step}
                    display="flex"
                    alignItems="center"
                    gap="2.5"
                    fontSize="sm"
                    color="text.primary"
                  >
                    <Flex
                      aria-hidden
                      align="center"
                      justify="center"
                      boxSize="5"
                      flexShrink={0}
                      borderRadius="full"
                      bg="bg.muted"
                      color="text.secondary"
                      fontSize="2xs"
                      textStyle="numeric"
                    >
                      {index + 1}
                    </Flex>
                    {t(step)}
                  </chakra.li>
                ))}
              </chakra.ol>
              <Flex align="center" gap="2" color="text.muted" fontSize="xs">
                <Spinner size="xs" aria-hidden />
                <Text>
                  {t(qrDataUrl ? "qr.pair.waiting" : "qr.pair.starting")}
                </Text>
              </Flex>
            </Stack>
          </Flex>
        )}
      </Box>
      <WebhookSecretReveal secret={secret} />
    </Stack>
  );
}
