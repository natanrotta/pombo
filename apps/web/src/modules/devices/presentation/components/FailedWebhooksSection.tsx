import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime } from "@/shared/utils/date";
import {
  useResendWebhookDelivery,
  useWebhookDeliveries,
} from "@/modules/devices/presentation/hooks/useDevices";

interface FailedWebhooksSectionProps {
  deviceId: string;
}

/** The webhooks nobody received. Hidden while there are none. */
export function FailedWebhooksSection({
  deviceId,
}: FailedWebhooksSectionProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const { data: deliveries = [] } = useWebhookDeliveries(deviceId);
  const resend = useResendWebhookDelivery(deviceId);

  if (deliveries.length === 0) return null;

  return (
    <SectionCard>
      <Text textStyle="title" color="text.primary" mb={1}>
        {t("failedWebhooks.title")}
      </Text>
      <Text textStyle="caption" color="text.muted" mb={3}>
        {t("failedWebhooks.description")}
      </Text>
      <Box as="ul" listStyleType="none" data-cy="failed-webhooks">
        {deliveries.map((delivery) => (
          <Flex
            as="li"
            key={delivery.id}
            align="center"
            justify="space-between"
            gap={3}
            py={2.5}
            borderTopWidth="1px"
            borderColor="border.subtle"
          >
            <Stack gap={0.5} minW={0}>
              <Text textStyle="label" color="text.primary">
                {t(`webhooks.${delivery.hook}`)}
              </Text>
              <Text textStyle="caption" color="text.muted">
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
    </SectionCard>
  );
}
