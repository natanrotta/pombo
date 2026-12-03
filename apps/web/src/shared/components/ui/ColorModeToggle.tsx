import { memo } from "react";
import { chakra, Flex, Icon } from "@chakra-ui/react";
import { useColorMode } from "@/components/ui/color-mode";
import { FiMoon, FiSun } from "@/shared/components/icons";
import type { IconType } from "@/shared/components/icons";
import { useTranslation } from "react-i18next";
import {
  segmentedItem,
  segmentedTrack,
} from "@/shared/components/ui/segmented";

interface ColorModeToggleProps {
  /** `pill` on the auth screens, `rounded` inside a settings card. */
  shape?: "pill" | "rounded";
}

type Mode = "dark" | "light";

/**
 * Two segmented buttons — moon and sun — with a chip under the current mode. The pressed state (`aria-pressed`) is what a screen reader
 * announces; each button carries its own label ("dark theme" / "light theme").
 */
function ColorModeToggleComponent({ shape = "rounded" }: ColorModeToggleProps) {
  const { t } = useTranslation("common");
  const { colorMode, setColorMode } = useColorMode();

  const options: { mode: Mode; icon: IconType; label: string }[] = [
    { mode: "dark", icon: FiMoon, label: t("theme.dark") },
    { mode: "light", icon: FiSun, label: t("theme.light") },
  ];

  return (
    <Flex
      {...segmentedTrack}
      borderRadius={shape === "pill" ? "full" : segmentedTrack.borderRadius}
    >
      {options.map(({ mode, icon: ModeIcon, label }) => {
        const isActive = colorMode === mode;
        return (
          <chakra.button
            key={mode}
            type="button"
            aria-label={label}
            aria-pressed={isActive}
            data-cy={`color-mode-${mode}`}
            onClick={() => setColorMode(mode)}
            display="grid"
            placeItems="center"
            w={shape === "pill" ? "38px" : "36px"}
            {...segmentedItem(isActive)}
            borderRadius={shape === "pill" ? "full" : "7px"}
          >
            <Icon boxSize={3.5}>
              <ModeIcon />
            </Icon>
          </chakra.button>
        );
      })}
    </Flex>
  );
}

export const ColorModeToggle = memo(ColorModeToggleComponent);
