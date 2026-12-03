import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiAlertTriangle } from "@/shared/components/icons";
import { Panel } from "@/shared/components/ui/Panel";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime } from "@/shared/utils/date";
import { ToneTile } from "@/modules/devices/presentation/components/ToneTile";
import {
  useResendWebhookDelivery,
  useWebhookDeliveries,
} from "@/modules/devices/presentation/hooks/useDevices";

interface FailedWebhooksPanelProps {
  deviceId: string;
}

/** The webhooks nobody received, to resend. Hidden while there are none. */
export function FailedWebhooksPanel({ deviceId }: FailedWebhooksPanelProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const { data: deliveries = [] } = useWebhookDeliveries(deviceId);
  const resend = useResendWebhookDelivery(deviceId);

  if (deliveries.length === 0) return null;

  return (
    <Panel
      icon={<ToneTile icon={FiAlertTriangle} tone="error" />}
      title={t("failedWebhooks.title")}
      description={t("failedWebhooks.description")}
    >
      <Box as="ul" listStyleType="none" data-cy="failed-webhooks">
        {deliveries.map((delivery) => (
          <Flex
            as="li"
            key={delivery.id}
            align="center"
            justify="space-between"
            gap="3"
            px="4"
            py="2.5"
            borderTopWidth="1px"
            borderColor="border.subtle"
            _first={{ borderTopWidth: 0 }}
          >
            <Stack gap="0.5" minW={0}>
              <Text fontSize="sm" fontWeight="500" color="text.primary">
                {t(`webhooks.${delivery.hook}`)}
              </Text>
              <Text fontSize="xs" color="text.muted">
                {t("failedWebhooks.summary", {
                  date: formatDateTime(delivery.createdAt),
                  attempts: delivery.attempts,
                })}{" "}
                {delivery.lastStatusCode !== null
                  ? `HTTP ${delivery.lastStatusCode}`
                  : delivery.lastError &&
                    t(`failedWebhooks.errors.${delivery.lastError}`, {
                      defaultValue: delivery.lastError,
                    })}
              </Text>
            </Stack>
            <Button
              variant="outline"
              size="xs"
              flexShrink={0}
              loading={resend.isPending && resend.variables === delivery.id}
              disabled={resend.isPending}
              onClick={() =>
                resend.mutate(delivery.id, {
                  onSuccess: () => showSuccess(t("failedWebhooks.resent")),
                })
              }
            >
              {t("failedWebhooks.resend")}
            </Button>
          </Flex>
        ))}
      </Box>
    </Panel>
  );
}
