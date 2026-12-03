import { useState } from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiActivity } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { Panel } from "@/shared/components/ui/Panel";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { formatDateTime } from "@/shared/utils/date";
import { DeviceStatusBadge } from "@/modules/devices/presentation/components/DeviceStatusBadge";
import { useConnectionLog } from "@/modules/devices/presentation/hooks/useDevices";

const COLLAPSED_ENTRIES = 6;

interface DeviceConnectionLogSectionProps {
  deviceId: string;
}

/** The history that answers "why did it go offline?". */
export function DeviceConnectionLogSection({
  deviceId,
}: DeviceConnectionLogSectionProps) {
  const { t } = useTranslation("devices");
  const { data: entries = [], isLoading, isError } = useConnectionLog(deviceId);
  const [isExpanded, setIsExpanded] = useState(false);

  if (isLoading) return <SectionCardSkeleton lines={4} />;

  const shown = isExpanded ? entries : entries.slice(0, COLLAPSED_ENTRIES);

  return (
    <Panel
      title={t("log.title")}
      description={t("log.description")}
      data-cy="device-connection-log"
      actions={
        entries.length > COLLAPSED_ENTRIES ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsExpanded((expanded) => !expanded)}
          >
            {t(isExpanded ? "log.showLess" : "log.viewAll")}
          </Button>
        ) : null
      }
    >
      {entries.length === 0 ? (
        <Box p="4">
          <EmptyState
            icon={FiActivity}
            title={t(isError ? "log.error.title" : "log.empty.title")}
            description={t(
              isError ? "log.error.description" : "log.empty.description",
            )}
            size="sm"
          />
        </Box>
      ) : (
        <Box as="ol" listStyleType="none" data-cy="connection-log">
          {shown.map((entry) => (
            <Flex
              as="li"
              key={entry.id}
              direction={{ base: "column", md: "row" }}
              align={{ base: "flex-start", md: "center" }}
              gap={{ base: 1, md: 6 }}
              px="4"
              py="3"
              _notFirst={{
                borderTopWidth: "1px",
                borderColor: "border.subtle",
              }}
            >
              <Text
                textStyle="numeric"
                fontSize="sm"
                color="text.muted"
                minW="150px"
              >
                {formatDateTime(entry.createdAt)}
              </Text>
              <Box minW="110px">
                <DeviceStatusBadge status={entry.status} isPast />
              </Box>
              <Text fontSize="sm" color="text.secondary">
                {entry.reason &&
                  t(`reason.${entry.reason}`, { defaultValue: entry.reason })}
                {entry.code !== null && ` (${entry.code})`}
              </Text>
            </Flex>
          ))}
        </Box>
      )}
    </Panel>
  );
}
