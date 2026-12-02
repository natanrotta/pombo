import { Box, Flex, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { FiSmartphone } from "@/shared/components/icons";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { InfoRow } from "@/shared/components/ui/InfoRow";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { formatDateTime } from "@/shared/utils/date";
import { accountErrorText } from "@/modules/official";
import { DeleteDeviceButton } from "@/modules/devices/presentation/components/DeleteDeviceButton";
import { DeviceAlerts } from "@/modules/devices/presentation/components/DeviceAlerts";
import { DeviceStatusBadge } from "@/modules/devices/presentation/components/DeviceStatusBadge";
import { DeviceWebhooksSection } from "@/modules/devices/presentation/components/DeviceWebhooksSection";
import { FailedWebhooksSection } from "@/modules/devices/presentation/components/FailedWebhooksSection";
import { InstagramSetupChecklist } from "@/modules/devices/presentation/components/InstagramSetupChecklist";
import { InstagramTokenSection } from "@/modules/devices/presentation/components/InstagramTokenSection";
import { WaitingChatsSection } from "@/modules/devices/presentation/components/WaitingChatsSection";
import type { InstagramDevice } from "@/modules/devices/domain/entities/Device";

interface InstagramDeviceDetailProps {
  device: InstagramDevice;
}

/** The detail of an account of Instagram. Like an official number, it has no
 *  session: there is nothing to pair, connect or disconnect. */
export function InstagramDeviceDetail({ device }: InstagramDeviceDetailProps) {
  const { t } = useTranslation("devices");
  const { t: tOfficial } = useTranslation("official");
  const { statusReason, tokenExpiresAt } = device;

  return (
    <>
      <PageHeader
        icon={FiSmartphone}
        parent={{ label: t("list.title"), to: ROUTE_PATHS.devices }}
        title={device.name}
        description={t("instagram.description")}
        actions={<DeviceTypeIcon type={device.type} showLabel />}
      />

      <Flex direction="column" gap={5}>
        <DeviceAlerts device={device} />

        <SectionCard data-cy="instagram-summary">
          <Flex
            direction={{ base: "column", md: "row" }}
            justify="space-between"
            align={{ base: "stretch", md: "flex-start" }}
            gap={5}
          >
            <SimpleGrid columns={{ base: 1, sm: 2, lg: 3 }} gap={5} flex="1">
              <Stack gap={1.5} align="flex-start">
                <Text textStyle="caption" color="text.muted">
                  {t("detail.statusLabel")}
                </Text>
                <DeviceStatusBadge status={device.status} />
                {statusReason && (
                  <Text textStyle="caption" color="text.muted">
                    {accountErrorText(statusReason, tOfficial) ??
                      t("official.reason", { reason: statusReason })}
                  </Text>
                )}
              </Stack>
              <InfoRow
                label={t("instagram.username")}
                value={`@${device.username}`}
              />
              <InfoRow
                label={t("instagram.api")}
                value={t(`instagram.apis.${device.api}`, {
                  defaultValue: device.api,
                })}
              />
              <InfoRow
                label={t("instagram.instagramId")}
                value={device.instagramId}
                action={
                  <CopyButton
                    size="xs"
                    value={device.instagramId}
                    ariaLabel={t("instagram.copyInstagramId")}
                  />
                }
              />
              <InfoRow
                label={t("official.tokenExpiresAt")}
                value={
                  tokenExpiresAt
                    ? formatDateTime(tokenExpiresAt)
                    : t("official.tokenNeverExpires")
                }
              />
              <InfoRow
                label={t("official.firstWebhookAt")}
                value={
                  device.firstWebhookAt
                    ? formatDateTime(device.firstWebhookAt)
                    : t("official.noWebhookYet")
                }
              />
            </SimpleGrid>
            <Box flexShrink={0}>
              <DeleteDeviceButton device={device} />
            </Box>
          </Flex>
        </SectionCard>

        {device.status === "PENDING_WEBHOOK" && (
          <SectionCard>
            <InstagramSetupChecklist />
          </SectionCard>
        )}
        <InstagramTokenSection deviceId={device.id} />
        <FailedWebhooksSection deviceId={device.id} />
        <DeviceWebhooksSection device={device} />
        <WaitingChatsSection device={device} />
      </Flex>
    </>
  );
}
