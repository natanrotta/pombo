import { memo } from "react";
import { chakra, Flex, Icon } from "@chakra-ui/react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AccountMenu } from "@/shared/components/layout/AccountMenu";
import { SlidingHighlight } from "@/shared/components/layout/SlidingHighlight";
import { UnreadDot } from "@/shared/components/layout/UnreadDot";
import {
  activeNavigationIndex,
  navigationItems,
  type NavigationItem,
} from "@/shared/components/layout/navigation";
import { useArrowKeyFocus } from "@/shared/hooks/useArrowKeyFocus";

const NavItemLink = chakra(Link);

// One bottom bar per app, so one fixed shared-layout id is enough.
const HIGHLIGHT_ID = "mobile-bottom-nav-highlight";

interface MobileBottomNavProps {
  hasUnread: boolean;
}

/** The rail of a narrow screen, under the panel: the same items (icons only,
 *  the names stay for screen readers) and the account menu at the end. */
export const MobileBottomNav = memo(function MobileBottomNav({
  hasUnread,
}: MobileBottomNavProps) {
  const { t } = useTranslation("common");
  const { pathname } = useLocation();
  const activeIndex = activeNavigationIndex(pathname);
  const handleKeyDown = useArrowKeyFocus("horizontal");

  return (
    <Flex
      align="center"
      gap={2}
      flexShrink={0}
      px={1}
      pt={2}
      pb="calc(env(safe-area-inset-bottom) + 8px)"
    >
      <Flex
        as="nav"
        aria-label={t("layout.mainNavigation")}
        flex="1"
        minW={0}
        onKeyDown={handleKeyDown}
      >
        {navigationItems.map((item, index) => (
          <NavItem
            key={item.id}
            item={item}
            isActive={index === activeIndex}
            hasDot={Boolean(item.showsUnread) && hasUnread}
          />
        ))}
      </Flex>
      <AccountMenu placement="top-end" />
    </Flex>
  );
});

interface NavItemProps {
  item: NavigationItem;
  isActive: boolean;
  hasDot: boolean;
}

const NavItem = memo(function NavItem({
  item,
  isActive,
  hasDot,
}: NavItemProps) {
  const { t } = useTranslation("common");
  const ItemIcon = item.icon;
  const label = t(item.labelKey);

  return (
    <NavItemLink
      to={item.to}
      aria-current={isActive ? "page" : undefined}
      aria-label={hasDot ? t("nav.withUnread", { label }) : label}
      data-cy={`nav-${item.id}`}
      flex="1"
      minW={0}
      display="flex"
      justifyContent="center"
      borderRadius="full"
      color={isActive ? "text.primary" : "text.rail"}
      transition="color 0.15s ease"
      _hover={isActive ? undefined : { color: "text.rail-hover" }}
      _active={{ transform: "scale(0.94)" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "2px",
      }}
    >
      <Flex
        position="relative"
        align="center"
        justify="center"
        w="full"
        maxW={12}
        h={10}
        borderRadius="full"
      >
        {isActive && (
          <SlidingHighlight
            layoutId={HIGHLIGHT_ID}
            radius="full"
            style={{ background: "var(--chakra-colors-bg-shell)" }}
          />
        )}
        <Icon boxSize="19px" strokeWidth={1.7} position="relative">
          <ItemIcon />
        </Icon>
        {hasDot && <UnreadDot />}
      </Flex>
    </NavItemLink>
  );
});
