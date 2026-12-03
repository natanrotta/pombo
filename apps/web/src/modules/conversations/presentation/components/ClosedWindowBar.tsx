import type { ReactNode } from "react";
import { Button, chakra, Flex, Icon } from "@chakra-ui/react";
import { FiClock } from "@/shared/components/icons";

interface ClosedWindowBarProps {
  children: ReactNode;
  /** The way out, when there is one ("Escolher modelo"). */
  actionLabel?: string;
  onAction?: () => void;
}

/** Above the composer while nothing can be sent (the 24 h window closed):
 *  why, and the way out when there is one. Announced politely as it comes,
 *  like a `Notice`. */
export function ClosedWindowBar({
  children,
  actionLabel,
  onAction,
}: ClosedWindowBarProps) {
  return (
    <Flex
      align="center"
      gap="3"
      py="2.5"
      pe="2.5"
      ps="3.5"
      borderRadius="xl"
      bg="bg.panel"
      boxShadow="0 0 0 1px {colors.border.default}, {shadows.xs}"
      role="status"
      data-cy="closed-window-bar"
    >
      <Icon boxSize="4" color="text.muted" aria-hidden flexShrink={0}>
        <FiClock />
      </Icon>
      <chakra.span flex="1" fontSize="sm" color="text.secondary">
        {children}
      </chakra.span>
      {actionLabel && onAction ? (
        <Button size="xs" variant="solid" flexShrink={0} onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </Flex>
  );
}
