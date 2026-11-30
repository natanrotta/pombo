import { memo } from "react";
import { Box, Flex, Icon, Text } from "@chakra-ui/react";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { SlidingHighlight } from "@/shared/components/layout/SlidingHighlight";
import {
  navigationSections,
  type NavigationItem,
} from "@/shared/components/layout/navigation";

// Same source as the sidebar: the bottom nav is the flat list of every item.
const bottomNavItems: NavigationItem[] = navigationSections.flatMap(
  (section) => section.items,
);

// One bottom bar per app, so one fixed shared-layout id is enough.
const HIGHLIGHT_ID = "mobile-bottom-nav-highlight";

const NavItem = memo(function NavItem({ item }: { item: NavigationItem }) {
  const { t } = useTranslation("common");
  const ItemIcon = item.icon;

  return (
    <NavLink to={item.to} style={{ flex: 1, minWidth: 0 }}>
      {({ isActive }) => (
        <Flex
          direction="column"
          align="center"
          justify="center"
          py={2}
          color={isActive ? "text.primary" : "text.muted"}
          transition="color 0.15s ease"
          _active={{ transform: "scale(0.92)" }}
        >
          <Flex
            align="center"
            justify="center"
            w="full"
            maxW={12}
            h={9}
            position="relative"
            borderRadius="full"
          >
            {isActive && (
              <SlidingHighlight
                layoutId={HIGHLIGHT_ID}
                radius="full"
                style={{ background: "var(--chakra-colors-bg-hover)" }}
              />
            )}
            <Icon boxSize={5} position="relative">
              <ItemIcon />
            </Icon>
          </Flex>
          {/* Icons only on screen; the name stays for screen readers. */}
          <Text srOnly>{t(item.labelKey)}</Text>
        </Flex>
      )}
    </NavLink>
  );
});

/** The floating capsule: opaque, so no page text shows through the tabs. */
export const MobileBottomNav = memo(function MobileBottomNav() {
  const { t } = useTranslation("common");

  return (
    <Box
      display={{ base: "block", lg: "none" }}
      position="fixed"
      bottom="calc(env(safe-area-inset-bottom) + 12px)"
      left={3}
      right={3}
      zIndex={10}
      bg="bg.elevated"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="full"
      boxShadow="shadow.lg"
      overflow="hidden"
      px={1}
    >
      <Flex as="nav" aria-label={t("layout.mainNavigation")}>
        {bottomNavItems.map((item) => (
          <NavItem key={item.to} item={item} />
        ))}
      </Flex>
    </Box>
  );
});
