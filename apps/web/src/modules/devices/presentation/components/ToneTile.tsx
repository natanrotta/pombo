import { memo } from "react";
import { Flex, Icon } from "@chakra-ui/react";
import type { IconType } from "@/shared/components/icons";

export type Tone = "success" | "info" | "warning" | "error" | "neutral";

const TONES = {
  success: {
    bg: "status.success.bg",
    fg: "status.success.fg",
    ring: "inset 0 0 0 1px {colors.status.success.border}",
  },
  info: {
    bg: "status.info.bg",
    fg: "status.info.fg",
    ring: "inset 0 0 0 1px {colors.status.info.border}",
  },
  warning: {
    bg: "status.warning.bg",
    fg: "status.warning.fg",
    ring: "inset 0 0 0 1px {colors.status.warning.border}",
  },
  error: {
    bg: "status.error.bg",
    fg: "status.error.fg",
    ring: "inset 0 0 0 1px {colors.status.error.border}",
  },
  neutral: {
    bg: "status.neutral.bg",
    fg: "status.neutral.fg",
    ring: "inset 0 0 0 1px {colors.status.neutral.border}",
  },
} as const;

interface ToneTileProps {
  icon: IconType;
  tone: Tone;
}

/** The round tinted tile before a row of a panel (`.tl`): its color says the
 *  state of what the row is about. Decorative: the row says it in words. */
export const ToneTile = memo(function ToneTile({
  icon: TileIcon,
  tone,
}: ToneTileProps) {
  const { bg, fg, ring } = TONES[tone];
  return (
    <Flex
      aria-hidden
      data-tone={tone}
      align="center"
      justify="center"
      boxSize="7"
      flexShrink={0}
      borderRadius="full"
      bg={bg}
      color={fg}
      boxShadow={ring}
    >
      <Icon boxSize="3.5">
        <TileIcon />
      </Icon>
    </Flex>
  );
});
