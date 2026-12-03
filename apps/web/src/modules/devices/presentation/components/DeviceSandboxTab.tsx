import { Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Link as RouterLink } from "react-router-dom";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { FiFlask } from "@/shared/components/icons";
import { Panel } from "@/shared/components/ui/Panel";
import { ToneTile } from "@/modules/devices/presentation/components/ToneTile";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DeviceSandboxTabProps {
  device: Pick<Device, "id" | "name">;
}

/** The Sandbox still lives on its own page: this tab takes there, with the
 *  device already chosen. */
export function DeviceSandboxTab({ device }: DeviceSandboxTabProps) {
  const { t } = useTranslation("devices");
  const to = `${ROUTE_PATHS.sandbox}?${new URLSearchParams({ device: device.id })}`;

  return (
    <Panel
      icon={<ToneTile icon={FiFlask} tone="neutral" />}
      title={t("detail.sandbox.title")}
    >
      <Flex
        align={{ base: "stretch", sm: "center" }}
        direction={{ base: "column", sm: "row" }}
        gap="3"
        px="4"
        py="3.5"
      >
        <Text flex="1" fontSize="sm" color="text.secondary">
          {t("detail.sandbox.description", { name: device.name })}
        </Text>
        <Button asChild size="sm" flexShrink={0}>
          <RouterLink to={to}>{t("detail.sandbox.open")}</RouterLink>
        </Button>
      </Flex>
    </Panel>
  );
}
