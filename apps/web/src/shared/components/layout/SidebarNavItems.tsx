import { memo, useId } from "react";
import { chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Tooltip } from "@/components/ui/tooltip";
import { SlidingHighlight } from "@/shared/components/layout/SlidingHighlight";
import {
  navigationSections,
  type NavigationItem,
} from "@/shared/components/layout/navigation";
import type { SidebarVariant } from "@/shared/components/layout/SidebarNav";

const ItemLink = chakra(NavLink);

interface SidebarNavItemsProps {
  variant: SidebarVariant;
  onNavigate?: () => void;
}

export function SidebarNavItems({ variant, onNavigate }: SidebarNavItemsProps) {
  const { t } = useTranslation("common");
  // One per instance: the rail and the drawer can coexist.
  const highlightId = useId();

  return (
    <Flex
      as="nav"
      aria-label={t("layout.mainNavigation")}
      direction="column"
      justify="space-between"
      gap={4}
      flex={1}
      minH={0}
    >
      {navigationSections.map((section) => (
        <Flex key={section.id} direction="column" gap={1}>
          {section.items.map((item) => (
            <SidebarNavItem
              key={item.to}
              item={item}
              variant={variant}
              highlightId={highlightId}
              onNavigate={onNavigate}
            />
          ))}
        </Flex>
      ))}
    </Flex>
  );
}

interface SidebarNavItemProps extends SidebarNavItemsProps {
  item: NavigationItem;
  highlightId: string;
}

const SidebarNavItem = memo(function SidebarNavItem({
  item,
  variant,
  highlightId,
  onNavigate,
}: SidebarNavItemProps) {
  const { t } = useTranslation("common");
  const ItemIcon = item.icon;
  const label = t(item.labelKey);
  const isRail = variant === "rail";

  return (
    // Around the link, so the name also shows on keyboard focus.
    <Tooltip
      content={label}
      positioning={{ placement: "right" }}
      openDelay={200}
      disabled={!isRail}
    >
      <ItemLink
        to={item.to}
        onClick={onNavigate}
        aria-label={label}
        display="flex"
        alignItems="center"
        justifyContent={isRail ? "center" : "flex-start"}
        gap={3}
        position="relative"
        w={isRail ? 8 : "full"}
        h={isRail ? 8 : 10}
        px={isRail ? 0 : 3}
        borderRadius="lg"
        color="text.rail"
        transition="color 0.15s ease, background-color 0.15s ease"
        _hover={{
          bg: isRail ? "bg.nav-hover" : "bg.hover",
          color: "text.primary",
        }}
        _currentPage={{ color: "text.primary", bg: "transparent" }}
        _focusVisible={{
          outline: "2px solid",
          outlineColor: "border.focus",
          outlineOffset: "1px",
        }}
      >
        {({ isActive }: { isActive: boolean }) => (
          <>
            {isActive && (
              <SlidingHighlight
                layoutId={highlightId}
                style={
                  isRail
                    ? {
                        background: "var(--chakra-colors-bg-nav-active)",
                        boxShadow: "var(--chakra-shadows-nav-active)",
                      }
                    : { background: "var(--chakra-colors-bg-hover)" }
                }
              />
            )}
            <Icon boxSize={4} position="relative" flexShrink={0}>
              <ItemIcon />
            </Icon>
            {!isRail && (
              <Text position="relative" textStyle="label">
                {label}
              </Text>
            )}
          </>
        )}
      </ItemLink>
    </Tooltip>
  );
});
