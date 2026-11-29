import { useState } from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiActivity } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { SectionCard } from "@/shared/components/ui/SectionCard";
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
    <SectionCard>
      <Text textStyle="title" color="text.primary" mb={1}>
        {t("log.title")}
      </Text>
      <Text textStyle="caption" color="text.muted" mb={3}>
        {t("log.description")}
      </Text>

      {entries.length === 0 ? (
        <EmptyState
          icon={FiActivity}
          title={t(isError ? "log.error.title" : "log.empty.title")}
          description={t(
            isError ? "log.error.description" : "log.empty.description",
          )}
          size="sm"
        />
      ) : (
        <Box as="ol" listStyleType="none" data-cy="connection-log">
          {shown.map((entry) => (
            <Flex
              as="li"
              key={entry.id}
              direction={{ base: "column", md: "row" }}
              align={{ base: "flex-start", md: "center" }}
              gap={{ base: 1, md: 3 }}
              py={2.5}
              borderTopWidth="1px"
              borderColor="border.subtle"
            >
              <Text
                textStyle="numeric"
                fontSize="xs"
                color="text.muted"
                minW="130px"
              >
                {formatDateTime(entry.createdAt)}
              </Text>
              <DeviceStatusBadge status={entry.status} isPast />
              <Text textStyle="caption" color="text.secondary">
                {entry.reason &&
                  t(`reason.${entry.reason}`, { defaultValue: entry.reason })}
                {entry.code !== null && ` (${entry.code})`}
              </Text>
            </Flex>
          ))}
        </Box>
      )}

      {entries.length > COLLAPSED_ENTRIES && (
        <Button
          variant="ghost"
          size="xs"
          mt={2}
          onClick={() => setIsExpanded((expanded) => !expanded)}
        >
          {t(isExpanded ? "log.showLess" : "log.showAll", {
            count: entries.length,
          })}
        </Button>
      )}
    </SectionCard>
  );
}
