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
import { OfficialSetupChecklist } from "@/modules/devices/presentation/components/OfficialSetupChecklist";
import { OfficialTokenSection } from "@/modules/devices/presentation/components/OfficialTokenSection";
import { WaitingChatsSection } from "@/modules/devices/presentation/components/WaitingChatsSection";
import type { OfficialDevice } from "@/modules/devices/domain/entities/Device";

interface OfficialDeviceDetailProps {
  device: OfficialDevice;
}

/** The detail of an official device. It has no session, so there is nothing to
 *  pair, connect or disconnect. */
export function OfficialDeviceDetail({ device }: OfficialDeviceDetailProps) {
  const { t } = useTranslation("devices");
  const { t: tOfficial } = useTranslation("official");
  const { statusReason, qualityRating, tokenExpiresAt } = device;

  return (
    <>
      <PageHeader
        icon={FiSmartphone}
        parent={{ label: t("list.title"), to: ROUTE_PATHS.devices }}
        title={device.name}
        description={t("official.description")}
        actions={<DeviceTypeIcon type={device.type} showLabel />}
      />

      <Flex direction="column" gap={5}>
        <DeviceAlerts device={device} />

        <SectionCard data-cy="official-summary">
          <Flex
            direction={{ base: "column", md: "row" }}
            justify="space-between"
            align={{ base: "stretch", md: "flex-start" }}
            gap={5}
          >
            <SimpleGrid columns={{ base: 1, sm: 2, lg: 4 }} gap={5} flex="1">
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
                label={t("detail.identifier")}
                value={device.displayPhoneNumber}
              />
              <InfoRow
                label={t("official.verifiedName")}
                value={device.verifiedName ?? "—"}
              />
              <InfoRow
                label={t("official.quality")}
                value={
                  qualityRating
                    ? t(`official.qualityRating.${qualityRating}`, {
                        defaultValue: qualityRating,
                      })
                    : "—"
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
                label={t("official.wabaId")}
                value={device.wabaId}
                action={
                  <CopyButton
                    size="xs"
                    value={device.wabaId}
                    ariaLabel={t("official.copyWabaId")}
                  />
                }
              />
              <InfoRow
                label={t("official.phoneNumberId")}
                value={device.phoneNumberId}
                action={
                  <CopyButton
                    size="xs"
                    value={device.phoneNumberId}
                    ariaLabel={t("official.copyPhoneNumberId")}
                  />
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
            <OfficialSetupChecklist />
          </SectionCard>
        )}
        <OfficialTokenSection deviceId={device.id} />
        <FailedWebhooksSection deviceId={device.id} />
        <DeviceWebhooksSection device={device} />
        <WaitingChatsSection device={device} />
      </Flex>
    </>
  );
}
