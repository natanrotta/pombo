import { useMemo } from "react";
import { Box, Flex, SimpleGrid } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { FiSend } from "@/shared/components/icons";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { ListPageSkeleton } from "@/shared/components/skeletons/ListPageSkeleton";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import {
  canSendNow,
  DEVICE_CAPABILITIES,
  useDevicesList,
} from "@/modules/devices";
import { useSandboxComposer } from "@/modules/messaging/presentation/hooks/useSandboxComposer";
import { SandboxComposer } from "@/modules/messaging/presentation/components/SandboxComposer";
import { SandboxQueue } from "@/modules/messaging/presentation/components/SandboxQueue";

export function SandboxPage() {
  const { t } = useTranslation("sandbox");
  const navigate = useNavigate();

  const { data: devices = [], isLoading } = useDevicesList();
  const sendableDevices = useMemo(
    // An account of Instagram only answers whoever wrote: not a sandbox send.
    () =>
      devices.filter(
        (device) =>
          canSendNow(device) &&
          DEVICE_CAPABILITIES[device.type].sendTypes.length > 0,
      ),
    [devices],
  );
  const composer = useSandboxComposer(sendableDevices);

  return (
    <>
      <PageHeader
        icon={FiSend}
        title={t("title")}
        description={t("description")}
        actions={
          sendableDevices.length > 0 ? (
            <Flex
              align="center"
              gap={2}
              bg="bg.surface"
              borderWidth="1px"
              borderColor="border.subtle"
              borderRadius="full"
              boxShadow="shadow.control"
              px={3}
              h={8}
              fontSize="sm"
              fontWeight="500"
              color="text.primary"
              whiteSpace="nowrap"
            >
              <Box as="span" boxSize={2} borderRadius="full" bg="status.success.solid" />
              {t("ready", { count: sendableDevices.length })}
            </Flex>
          ) : undefined
        }
      />

      {isLoading ? (
        <ListPageSkeleton />
      ) : sendableDevices.length === 0 ? (
        <EmptyState
          icon={FiSend}
          title={t("empty.title")}
          description={t("empty.description")}
          actionLabel={t("empty.action")}
          onAction={() => navigate(ROUTE_PATHS.devices)}
        />
      ) : (
        <SimpleGrid columns={{ base: 1, lg: 2 }} gap={5} alignItems="start">
          <SandboxComposer composer={composer} />
          {/* Response — the live send queue of the last burst */}
          <SandboxQueue
            items={composer.sends}
            isSending={composer.isSending}
            onCheck={composer.checkSend}
            onDismiss={composer.dismissSend}
            onClear={composer.clearSends}
          />
        </SimpleGrid>
      )}
    </>
  );
}
