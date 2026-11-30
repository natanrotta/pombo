import { Box, Button, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiPlus } from "@/shared/components/icons";
import type { ListView } from "@/shared/components/ui/ViewToggle";
import { ConnectTile } from "@/modules/devices/presentation/components/ConnectTile";
import { DeviceCard } from "@/modules/devices/presentation/components/DeviceCard";
import { DeviceRow } from "@/modules/devices/presentation/components/DeviceRow";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DevicesCollectionProps {
  devices: Device[];
  view: ListView;
  onOpen: (id: string) => void;
  onHover: (id: string) => void;
  onDelete: (id: string) => void;
  onDisconnect: (id: string) => void;
  onAdd: () => void;
}

/** The devices as cards or as rows. Both end with a way to add one more. */
export function DevicesCollection({
  devices,
  view,
  onOpen,
  onHover,
  onDelete,
  onDisconnect,
  onAdd,
}: DevicesCollectionProps) {
  const { t } = useTranslation("devices");

  if (view === "grid") {
    return (
      <Box
        display="grid"
        gridTemplateColumns="repeat(auto-fill, minmax(280px, 1fr))"
        gap={3}
        alignItems="stretch"
      >
        {devices.map((device) => (
          <DeviceCard
            key={device.id}
            device={device}
            onOpen={onOpen}
            onHover={onHover}
            onDelete={onDelete}
            onDisconnect={onDisconnect}
          />
        ))}
        <ConnectTile
          label={t("list.connect.title")}
          hint={t("list.connect.hint")}
          onClick={onAdd}
        />
      </Box>
    );
  }

  return (
    <Box
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="2xl"
      boxShadow="shadow.card"
      overflow="hidden"
    >
      <Flex
        px={4.5}
        py={3}
        gap={3.5}
        borderBottomWidth="1px"
        borderColor="border.subtle"
        bg="bg.muted"
        textStyle="caption"
        color="text.muted"
      >
        <Text flex={1} minW={0}>
          {t("list.columns.device")}
        </Text>
        <Text display={{ base: "none", md: "block" }} w="132px" flexShrink={0}>
          {t("list.columns.status")}
        </Text>
        <Box display={{ base: "none", md: "block" }} w="120px" />
      </Flex>
      {devices.map((device) => (
        <DeviceRow
          key={device.id}
          device={device}
          onOpen={onOpen}
          onHover={onHover}
        />
      ))}
      <Button
        variant="ghost"
        w="100%"
        h="48px"
        borderRadius="0"
        borderTopWidth="1px"
        borderColor="border.subtle"
        color="text.secondary"
        onClick={onAdd}
      >
        <Icon boxSize={3.5}>
          <FiPlus />
        </Icon>
        {t("list.connect.title")}
      </Button>
    </Box>
  );
}
