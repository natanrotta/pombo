import { memo } from "react";
import { Button, Flex, Icon, Text, VStack } from "@chakra-ui/react";
import { FiInbox } from "@/shared/components/icons";
import type { IconType } from "@/shared/components/icons";

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Secondary action shown as a ghost link next to the primary CTA. */
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  icon?: IconType;
  size?: "sm" | "md" | "lg";
}

const PADDING_Y = {
  sm: { base: 8, md: 10 },
  md: { base: 12, md: 20 },
  lg: { base: 16, md: 28 },
} as const;

/** A plain outline icon, a title and one line of help: nothing to decorate. */
function EmptyStateComponent({
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  icon: IconComponent = FiInbox,
  size = "md",
}: EmptyStateProps) {
  return (
    <VStack gap={1} textAlign="center" py={PADDING_Y[size]} px={4}>
      <Icon boxSize={6} color="text.muted" mb={2} aria-hidden>
        <IconComponent />
      </Icon>
      <Text textStyle="title" color="text.primary">
        {title}
      </Text>
      <Text textStyle="body" color="text.muted" maxW="sm">
        {description}
      </Text>
      {actionLabel && onAction ? (
        <Flex align="center" gap={2} mt={4}>
          <Button data-cy="empty-state-action" onClick={onAction}>
            {actionLabel}
          </Button>
          {secondaryActionLabel && onSecondaryAction ? (
            <Button variant="ghost" onClick={onSecondaryAction}>
              {secondaryActionLabel}
            </Button>
          ) : null}
        </Flex>
      ) : null}
    </VStack>
  );
}

export const EmptyState = memo(EmptyStateComponent);
