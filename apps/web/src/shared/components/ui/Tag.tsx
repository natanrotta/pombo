import { memo, type ReactNode } from "react";
import { chakra, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiX } from "@/shared/components/icons";

interface TagProps {
  children: ReactNode;
  /** A leading glyph or logo, 12px. */
  icon?: ReactNode;
  /** Shows an × that removes the tag (an active filter). */
  onRemove?: () => void;
  /** The accessible name of the × (defaults to "Remover <children>"). */
  removeLabel?: string;
}

/**
 * The tag (`.tag`): a small gray chip that names a category, a scope or an
 * active filter. Quieter than a pill: it carries no state, so no color.
 */
export const Tag = memo(function Tag({
  children,
  icon,
  onRemove,
  removeLabel,
}: TagProps) {
  const { t } = useTranslation("common");
  return (
    <Flex
      as="span"
      data-cy="tag"
      display="inline-flex"
      align="center"
      gap="5px"
      h="5"
      pl="7px"
      pr={onRemove ? "2px" : "7px"}
      borderRadius="sm"
      bg="bg.hover"
      color="text.secondary"
      textStyle="tag"
      whiteSpace="nowrap"
      maxW="full"
    >
      {icon ? (
        <chakra.span
          display="inline-flex"
          boxSize="3"
          flexShrink={0}
          aria-hidden
        >
          {icon}
        </chakra.span>
      ) : null}
      <chakra.span overflow="hidden" textOverflow="ellipsis">
        {children}
      </chakra.span>
      {onRemove ? (
        <chakra.button
          type="button"
          onClick={onRemove}
          aria-label={
            removeLabel ??
            t("tag.remove", {
              name: typeof children === "string" ? children : "",
            })
          }
          display="grid"
          placeItems="center"
          boxSize="4"
          borderRadius="2xs"
          color="text.muted"
          transition="background-color 150ms ease, color 150ms ease"
          _hover={{ bg: "bg.active", color: "text.primary" }}
          _focusVisible={{ outline: "2px solid", outlineColor: "border.brand" }}
        >
          <FiX width={10} height={10} aria-hidden />
        </chakra.button>
      ) : null}
    </Flex>
  );
});
