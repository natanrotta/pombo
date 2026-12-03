import { memo, type ReactNode } from "react";
import { Box, Button, Flex, Heading, Icon, Link, Text } from "@chakra-ui/react";
import { Link as RouterLink } from "react-router-dom";
import { FiChevronRight, FiPlus } from "@/shared/components/icons";
import type { IconType } from "@/shared/components/icons";
import {
  PAGE_GUTTER_TOP,
  PAGE_GUTTER_TOP_BLEED,
  PAGE_GUTTER_X,
  PAGE_GUTTER_X_BLEED,
} from "@/shared/constants/layout";

interface PageHeaderAction {
  label: string;
  onClick: () => void;
  icon?: IconType;
}

interface PageHeaderProps {
  title: string;
  /** The page's glyph, on a small tile before the title. */
  icon: IconType;
  /** The page above this one: a breadcrumb link before the title. */
  parent?: { label: string; to: string };
  /** One line under the title. */
  description?: string;
  count?: number;
  countLabel?: string;
  primaryAction?: PageHeaderAction;
  actions?: ReactNode;
}

/**
 * The band across the top of every page (`.hdr`): icon tile, optional
 * breadcrumb, the title over its description, and the actions, closed by a
 * hairline. It bleeds to the panel's edges and stays put while the page
 * scrolls under it.
 */
function PageHeaderComponent({
  title,
  icon: PageIcon,
  parent,
  description,
  count,
  countLabel,
  primaryAction,
  actions,
}: PageHeaderProps) {
  return (
    <Flex
      align="center"
      wrap={{ base: "wrap", md: "nowrap" }}
      columnGap="2.5"
      rowGap={3}
      minH={{ base: "60px", md: "76px" }}
      mx={PAGE_GUTTER_X_BLEED}
      mt={PAGE_GUTTER_TOP_BLEED}
      mb={PAGE_GUTTER_TOP}
      px={PAGE_GUTTER_X}
      pt={{ base: 2.5, md: 3 }}
      pb={{ base: 2.5, md: 2 }}
      position="sticky"
      top={0}
      zIndex={3}
      bg="bg.shell"
      borderBottomWidth="1px"
      borderColor="border.subtle"
      data-cy="page-header"
    >
      <Flex align="center" gap="2.5" minW={0} flex="1">
        <Flex
          align="center"
          justify="center"
          boxSize={9}
          flexShrink={0}
          me="0.5"
          borderRadius="lg"
          bgGradient="to-b"
          gradientFrom="bg.shell"
          gradientTo="bg.hover"
          boxShadow="0 0 0 1px {colors.border.default}"
          color="text.primary"
          aria-hidden
        >
          <Icon boxSize="17px" strokeWidth={1.8}>
            <PageIcon />
          </Icon>
        </Flex>

        {parent && (
          <Flex align="center" gap={2} flexShrink={0} color="text.muted">
            <Link
              asChild
              fontSize="sm"
              color="text.muted"
              _hover={{ color: "text.primary" }}
            >
              <RouterLink to={parent.to}>{parent.label}</RouterLink>
            </Link>
            <Icon boxSize={3.5} aria-hidden>
              <FiChevronRight />
            </Icon>
          </Flex>
        )}

        <Flex direction="column" minW={0} lineHeight="1.3">
          <Flex align="baseline" gap={2} minW={0}>
            <Heading
              as="h1"
              textStyle="title"
              color="text.primary"
              truncate
              title={title}
            >
              {title}
            </Heading>
            {count !== undefined && (
              <Text fontSize="sm" color="text.muted" whiteSpace="nowrap">
                {count} {countLabel}
              </Text>
            )}
          </Flex>
          {description && (
            <Text
              textStyle="subtitle"
              lineHeight="1.3"
              color="text.muted"
              truncate
              title={description}
            >
              {description}
            </Text>
          )}
        </Flex>
      </Flex>

      {(primaryAction || actions) && (
        <Flex align="center" gap={2} flexShrink={0} wrap="wrap">
          {actions}
          {primaryAction && <PrimaryAction action={primaryAction} />}
        </Flex>
      )}
    </Flex>
  );
}

/** Split out so the caller's icon can be bound to a capitalized local: JSX
 *  resolves a lowercase tag to an intrinsic element. */
function PrimaryAction({ action }: { action: PageHeaderAction }) {
  const ActionIcon = action.icon ?? FiPlus;
  return (
    <Button onClick={action.onClick} data-cy="page-header-primary-action">
      <Box asChild boxSize={4}>
        <ActionIcon />
      </Box>
      {action.label}
    </Button>
  );
}

export const PageHeader = memo(PageHeaderComponent);
