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
  sm: { base: 8, md: 12 },
  md: { base: 12, md: 14 },
  lg: { base: 16, md: 24 },
} as const;

/** A round gray tile with an outline icon, a title, one line of help and an
 *  optional small action (the prototype's empty table). */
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
    <VStack gap="2.5" textAlign="center" py={PADDING_Y[size]} px={4}>
      <Flex
        align="center"
        justify="center"
        boxSize="11"
        borderRadius="full"
        bg="bg.hover"
        color="text.secondary"
        boxShadow="inset 0 0 0 1px {colors.border.default}"
        aria-hidden
      >
        <Icon boxSize="18px">
          <IconComponent />
        </Icon>
      </Flex>
      <VStack gap="1">
        <Text textStyle="title" color="text.primary">
          {title}
        </Text>
        <Text textStyle="body" color="text.muted" maxW="sm">
          {description}
        </Text>
      </VStack>
      {actionLabel && onAction ? (
        <Flex align="center" gap={2} mt="1">
          {/* A filter that matched nothing (`sm`) gets the small outline action
              ("Limpar filtros"); an empty list gets the primary one. */}
          <Button
            data-cy="empty-state-action"
            size={size === "sm" ? "xs" : "sm"}
            variant={size === "sm" ? "outline" : "solid"}
            onClick={onAction}
          >
            {actionLabel}
          </Button>
          {secondaryActionLabel && onSecondaryAction ? (
            <Button
              size={size === "sm" ? "xs" : "sm"}
              variant="ghost"
              onClick={onSecondaryAction}
            >
              {secondaryActionLabel}
            </Button>
          ) : null}
        </Flex>
      ) : null}
    </VStack>
  );
}

export const EmptyState = memo(EmptyStateComponent);
