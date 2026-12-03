import { memo, type ReactNode } from "react";
import { Box } from "@chakra-ui/react";
import { Avatar } from "@/components/ui/avatar";
import { apiUrl } from "@/core/http/apiUrl";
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

const SIZES = {
  /** A line of the list. */
  md: { box: "9", fontSize: "xs", dot: "11px" },
  /** The header of the device's page. */
  lg: { box: "10", fontSize: "sm", dot: "12px" },
  /** The photo of the Identificação card, where it is changed. */
  xl: { box: "16", fontSize: "xl", dot: "14px" },
} as const;

interface DeviceAvatarProps {
  device: Pick<Device, "name" | "type" | "status" | "avatarUrl">;
  size?: keyof typeof SIZES;
  /** Instead of the dot of its state, at the same corner (the edit badge of
   *  the Identificação card). */
  badge?: ReactNode;
}

/** The device's own profile photo (`avatarUrl`), or its initials on a gray
 *  disc when it has none, with a dot of its state (`.dav`). Decorative: the
 *  name and the status are written next to it. */
export const DeviceAvatar = memo(function DeviceAvatar({
  device,
  size = "md",
  badge,
}: DeviceAvatarProps) {
  const look = SIZES[size];
  const phase = devicePhase(device);
  return (
    <Box aria-hidden position="relative" flexShrink={0} data-cy="device-avatar">
      <Avatar
        boxSize={look.box}
        bg="bg.hover"
        color="text.secondary"
        boxShadow="inset 0 0 0 1px {colors.border.subtle}"
        fontSize={look.fontSize}
        fontWeight="600"
        src={device.avatarUrl ? apiUrl(device.avatarUrl) : undefined}
        loading="lazy"
        fallback={deviceInitials(device.name)}
      />
      {badge ? (
        <Box position="absolute" right="-2px" bottom="-2px">
          {badge}
        </Box>
      ) : (
        <Box
          data-phase={phase}
          position="absolute"
          right="-1px"
          bottom="-1px"
          boxSize={look.dot}
          borderRadius="full"
          bg={DOT[phase]}
          boxShadow="0 0 0 2px {colors.bg.surface}"
        />
      )}
    </Box>
  );
});
