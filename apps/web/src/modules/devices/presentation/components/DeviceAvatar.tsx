import { memo } from "react";
import { Box, Flex } from "@chakra-ui/react";
import type { Device } from "@/modules/devices/domain/entities/Device";
import {
  devicePhase,
  type DevicePhase,
} from "@/modules/devices/presentation/utils/deviceCapabilities";
import { deviceInitials } from "@/modules/devices/presentation/utils/deviceDisplay";

// Online green, on its way blue, anything else red: the same as the pill.
const DOT: Record<DevicePhase, string> = {
  online: "status.success.solid",
  pending: "status.info.solid",
  offline: "status.error.solid",
};

interface DeviceAvatarProps {
  device: Pick<Device, "name" | "type" | "status">;
}

/** The initials of a device on a gray disc, with a dot of its state (`.dav`).
 *  Decorative: the row says the name and the status in words. */
export const DeviceAvatar = memo(function DeviceAvatar({
  device,
}: DeviceAvatarProps) {
  return (
    <Flex
      aria-hidden
      position="relative"
      flexShrink={0}
      boxSize="9"
      align="center"
      justify="center"
      borderRadius="full"
      bg="bg.hover"
      color="text.secondary"
      boxShadow="inset 0 0 0 1px {colors.border.subtle}"
      fontSize="xs"
      fontWeight="600"
    >
      {deviceInitials(device.name)}
      <Box
        data-phase={devicePhase(device)}
        position="absolute"
        right="-1px"
        bottom="-1px"
        boxSize="11px"
        borderRadius="full"
        bg={DOT[devicePhase(device)]}
        boxShadow="0 0 0 2px {colors.bg.surface}"
      />
    </Flex>
  );
});
