import { memo } from "react";
import { Box } from "@chakra-ui/react";

interface ProgressBarProps {
  /** From 0 to 1. */
  value: number;
  ariaLabel: string;
}

/** How much of a known amount of work is done, such as an upload. */
export const ProgressBar = memo(function ProgressBar({
  value,
  ariaLabel,
}: ProgressBarProps) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <Box
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      h={1}
      w="full"
      bg="bg.muted"
      borderRadius="full"
      overflow="hidden"
    >
      <Box
        h="full"
        bg="status.info.solid"
        borderRadius="full"
        transition="width 150ms ease"
        style={{ width: `${percent}%` }}
      />
    </Box>
  );
});
