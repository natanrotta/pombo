import { memo } from "react";
import { Box, Icon } from "@chakra-ui/react";
import type { DeviceType } from "@pingo/shared-types";
import { Avatar } from "@/components/ui/avatar";
import { FiUser, FiUsers } from "@/shared/components/icons";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";

const SIZES = {
  /** The header of a conversation. */
  sm: { box: "28px", fontSize: "2xs", glyph: 3.5, badge: 3 },
  /** A line of the list. */
  md: { box: "9", fontSize: "xs", glyph: 4, badge: 3.5 },
  /** The top of the details drawer. */
  lg: { box: "52px", fontSize: "md", glyph: 5, badge: 4.5 },
} as const;

interface ChatAvatarProps {
  /** The contact's or the group's name: its initials, when there is no
   *  photo. */
  name: string | null;
  /** The photo, when the channel gave one. */
  src?: string | null;
  isGroup?: boolean;
  size?: keyof typeof SIZES;
  /** A small seal of the channel at the corner. */
  channel?: DeviceType;
  /** What the seal says ("WhatsApp · Vendas"); the channel's name by default. */
  channelLabel?: string;
}

/**
 * Who a conversation is with (`.av`): the photo when there is one, the
 * initials when not, a group glyph for a group, and the channel's seal. The
 * photo is decorative: the name is always written next to it.
 */
export const ChatAvatar = memo(function ChatAvatar({
  name,
  src,
  isGroup = false,
  size = "md",
  channel,
  channelLabel,
}: ChatAvatarProps) {
  const look = SIZES[size];
  return (
    <Box position="relative" flexShrink={0} data-cy="chat-avatar">
      <Avatar
        aria-hidden="true"
        boxSize={look.box}
        bg="bg.hover"
        color="text.secondary"
        fontSize={look.fontSize}
        fontWeight="600"
        name={isGroup ? undefined : (name ?? undefined)}
        src={src ?? undefined}
        loading="lazy"
        icon={
          isGroup || !name ? (
            <Icon boxSize={look.glyph}>
              {isGroup ? <FiUsers /> : <FiUser />}
            </Icon>
          ) : undefined
        }
      />
      {channel ? (
        <Box
          position="absolute"
          right="-2px"
          bottom="-2px"
          display="grid"
          placeItems="center"
          borderRadius="25%"
          // A ring of the surface detaches the tile from the photo.
          boxShadow="0 0 0 2px {colors.bg.surface}"
        >
          <DeviceTypeIcon
            type={channel}
            variant="tile"
            boxSize={look.badge}
            label={channelLabel}
          />
        </Box>
      ) : null}
    </Box>
  );
});
