import { Box, chakra, Icon, Text } from "@chakra-ui/react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Avatar } from "@/components/ui/avatar";
import {
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { useColorMode } from "@/components/ui/color-mode";
import { FiLogOut, FiMoon, FiSun, FiUser } from "@/shared/components/icons";
import { AppVersion } from "@/shared/components/layout/AppVersion";
import type { SidebarVariant } from "@/shared/components/layout/SidebarNav";
import { useAuth } from "@/modules/auth";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";

interface SidebarUserMenuProps {
  variant: SidebarVariant;
}

/** Account row pinned to the bottom of the sidebar: profile, theme toggle,
 *  sign-out and the build version. Renders nothing without a user. */
export function SidebarUserMenu({ variant }: SidebarUserMenuProps) {
  const { t } = useTranslation("common");
  const { user, signOut, isSubmitting } = useAuth();
  const navigate = useNavigate();
  const { colorMode, toggleColorMode } = useColorMode();
  const isDark = colorMode === "dark";
  const isRail = variant === "rail";

  if (!user) return null;

  return (
    <MenuRoot positioning={{ placement: isRail ? "right-end" : "top-start" }}>
      <MenuTrigger asChild>
        <chakra.button
          type="button"
          data-cy="user-menu-trigger"
          aria-label={user.name}
          display="flex"
          alignItems="center"
          gap={3}
          minW={0}
          p={isRail ? 0 : 2}
          borderRadius={isRail ? "full" : "lg"}
          textAlign="left"
          cursor="pointer"
          transition="background-color 0.15s ease"
          _hover={{ bg: isRail ? undefined : "bg.hover" }}
          _focusVisible={{
            outline: "2px solid",
            outlineColor: "border.focus",
            outlineOffset: "2px",
          }}
        >
          {/* The tooltip wraps the avatar, not the trigger: around the trigger
              it would take over the menu's anchor. */}
          <Tooltip
            content={user.name}
            positioning={{ placement: "right" }}
            disabled={!isRail}
          >
            <Avatar
              boxSize={8}
              name={user.name}
              src={user.avatarUrl || undefined}
              bg="bg.brand.solid"
              color="text.onBrand"
              fontSize="xs"
              fontWeight="500"
              flexShrink={0}
            />
          </Tooltip>
          {!isRail && (
            <Box flex={1} minW={0}>
              <Text textStyle="label" color="text.primary" truncate>
                {user.name}
              </Text>
              <Text textStyle="caption" color="text.muted" truncate>
                {user.email}
              </Text>
            </Box>
          )}
        </chakra.button>
      </MenuTrigger>
      <MenuContent fontSize="sm">
        <MenuItem value="profile" onClick={() => navigate(ROUTE_PATHS.profile)}>
          <Icon boxSize={4}>
            <FiUser />
          </Icon>
          {t("nav.profile")}
        </MenuItem>
        <MenuItem
          value="color-mode"
          onClick={toggleColorMode}
          closeOnSelect={false}
        >
          <Icon boxSize={4}>{isDark ? <FiSun /> : <FiMoon />}</Icon>
          {isDark ? t("theme.switchToLight") : t("theme.switchToDark")}
        </MenuItem>
        <MenuSeparator />
        {/* Icon rendered as a child (not the `icon` prop) so the row's
         *  children are direct flex items — lets <AppVersion ml="auto">
         *  push the version to the far right. */}
        <MenuItem
          value="sign-out"
          data-cy="user-menu-sign-out"
          color="status.error.fg"
          onClick={signOut}
          disabled={isSubmitting}
        >
          <Icon boxSize={4} aria-hidden>
            <FiLogOut />
          </Icon>
          {t("actions.signOut")}
          <AppVersion ml="auto" pl={3} />
        </MenuItem>
      </MenuContent>
    </MenuRoot>
  );
}
