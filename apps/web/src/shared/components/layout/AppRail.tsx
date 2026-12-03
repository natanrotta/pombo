import { memo } from "react";
import { Box, chakra, Flex, Icon } from "@chakra-ui/react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { AccountMenu } from "@/shared/components/layout/AccountMenu";
import { BrandMark } from "@/shared/components/layout/BrandMark";
import { UnreadDot } from "@/shared/components/layout/UnreadDot";
import {
  activeNavigationIndex,
  navigationItems,
  type NavigationItem,
} from "@/shared/components/layout/navigation";
import { RAIL_WIDTH } from "@/shared/constants/layout";
import { useArrowKeyFocus } from "@/shared/hooks/useArrowKeyFocus";

const RailLink = chakra(Link);

/** An item (44px) and the gap after it. */
const ITEM_STEP = 52;

interface AppRailProps {
  hasUnread: boolean;
}

/**
 * The column of icons on the backdrop. The active item is a tab of the panel's
 * own color that reaches into it, and it slides to the next item instead of
 * jumping (it jumps under reduced motion). The arrows move between the items;
 * the account menu sits at the bottom.
 */
export function AppRail({ hasUnread }: AppRailProps) {
  const { t } = useTranslation("common");
  const { pathname } = useLocation();
  const activeIndex = activeNavigationIndex(pathname);
  const handleKeyDown = useArrowKeyFocus("vertical");

  return (
    <Flex
      position="relative"
      w={RAIL_WIDTH}
      flexShrink={0}
      direction="column"
      align="center"
    >
      <Box
        aria-hidden
        position="absolute"
        top={0}
        bottom={0}
        left="12px"
        w="52px"
        borderRadius="26px"
        bg="bg.rail"
        borderWidth="1px"
        borderColor="border.rail"
      />
      <Box position="relative" mt={2}>
        <BrandMark />
      </Box>

      <Flex
        as="nav"
        aria-label={t("layout.mainNavigation")}
        position="relative"
        w="full"
        direction="column"
        align="center"
        gap={2}
        mt="26px"
        onKeyDown={handleKeyDown}
      >
        <ActiveTab index={activeIndex} />
        {navigationItems.map((item, index) => (
          <RailItem
            key={item.id}
            item={item}
            isActive={index === activeIndex}
            hasDot={Boolean(item.showsUnread) && hasUnread}
          />
        ))}
      </Flex>

      <Box flex="1" />
      <Box position="relative" mb={2}>
        <AccountMenu placement="right-end" />
      </Box>
    </Flex>
  );
}

interface RailItemProps {
  item: NavigationItem;
  isActive: boolean;
  hasDot: boolean;
}

const RailItem = memo(function RailItem({
  item,
  isActive,
  hasDot,
}: RailItemProps) {
  const { t } = useTranslation("common");
  const ItemIcon = item.icon;
  const label = t(item.labelKey);

  return (
    // Around the link, so the name also shows on keyboard focus.
    <Tooltip
      content={label}
      positioning={{ placement: "right" }}
      openDelay={200}
    >
      <RailLink
        to={item.to}
        aria-current={isActive ? "page" : undefined}
        aria-label={hasDot ? t("nav.withUnread", { label }) : label}
        data-cy={`nav-${item.id}`}
        position="relative"
        zIndex={1}
        display="inline-flex"
        alignItems="center"
        justifyContent="center"
        boxSize="44px"
        borderRadius="full"
        color={isActive ? "text.primary" : "text.rail"}
        transition="color 0.3s ease, background-color 0.2s ease"
        _hover={
          isActive
            ? undefined
            : { color: "text.rail-hover", bg: "bg.rail-hover" }
        }
        _focusVisible={{
          outline: "2px solid",
          outlineColor: "border.focus",
          outlineOffset: "2px",
        }}
      >
        <Icon boxSize="19px" strokeWidth={1.7}>
          <ItemIcon />
        </Icon>
        {hasDot && <UnreadDot />}
      </RailLink>
    </Tooltip>
  );
});

/** The canvas-colored tab behind the active item (the tone of the open page), with the two inverted
 *  corners that join it to the panel. */
function ActiveTab({ index }: { index: number }) {
  const corner = (at: string) =>
    `radial-gradient(circle at ${at}, transparent 13.5px, {colors.bg.canvas} 14px)`;

  return (
    <Box
      aria-hidden
      data-cy="nav-active-tab"
      position="absolute"
      left="16px"
      w="60px"
      h="44px"
      top={`${Math.max(index, 0) * ITEM_STEP}px`}
      opacity={index >= 0 ? 1 : 0}
      borderStartRadius="22px"
      bg="bg.canvas"
      pointerEvents="none"
      transition="top 0.55s cubic-bezier(0.34, 1.25, 0.5, 1), opacity 0.25s ease"
      _motionReduce={{ transition: "none" }}
      _before={{
        content: '""',
        position: "absolute",
        right: 0,
        top: "-14px",
        boxSize: "14px",
        backgroundImage: corner("0 0"),
      }}
      _after={{
        content: '""',
        position: "absolute",
        right: 0,
        bottom: "-14px",
        boxSize: "14px",
        backgroundImage: corner("0 100%"),
      }}
    />
  );
}
