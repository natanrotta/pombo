import { Box, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Avatar } from "@/components/ui/avatar";
import {
  MenuContent,
  MenuItem,
  MenuItemGroup,
  MenuRadioItem,
  MenuRadioItemGroup,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { useColorMode } from "@/components/ui/color-mode";
import { FiLogOut, FiMoon, FiSettings, FiSun } from "@/shared/components/icons";
import { AppVersion } from "@/shared/components/layout/AppVersion";
import { useAuth, useChangeLanguage } from "@/modules/auth";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";

interface AccountMenuProps {
  /** `right-end` beside the rail, `top-end` above the bottom navigation. */
  placement: "right-end" | "top-end";
}

/** The account button on the backdrop, and its menu: settings, the theme,
 *  the language, sign-out and the build version. Nothing without a user. */
export function AccountMenu({ placement }: AccountMenuProps) {
  const { t } = useTranslation("common");
  const { user, signOut, isSubmitting } = useAuth();
  const { language, languages, changeLanguage } = useChangeLanguage();
  const { colorMode, toggleColorMode } = useColorMode();
  const navigate = useNavigate();
  const isDark = colorMode === "dark";

  if (!user) return null;

  return (
    <MenuRoot positioning={{ placement, gutter: 12 }}>
      <MenuTrigger asChild>
        <chakra.button
          type="button"
          data-cy="user-menu-trigger"
          aria-label={t("layout.account")}
          display="inline-flex"
          boxSize={9}
          p="2px"
          borderRadius="full"
          cursor="pointer"
          boxShadow="inset 0 0 0 2px {colors.border.rail-strong}"
          transition="box-shadow 0.2s ease"
          _hover={{ boxShadow: "inset 0 0 0 2px {colors.border.rail-active}" }}
          _expanded={{
            boxShadow: "inset 0 0 0 2px {colors.border.rail-active}",
          }}
          _focusVisible={{
            outline: "2px solid",
            outlineColor: "border.focus",
            outlineOffset: "2px",
          }}
        >
          <Avatar
            boxSize={8}
            name={user.name}
            src={user.avatarUrl || undefined}
            bg="bg.surface"
            color="text.primary"
            fontSize="xs"
            fontWeight="600"
          />
        </chakra.button>
      </MenuTrigger>
      <MenuContent w="248px" data-cy="user-menu">
        <Flex align="center" gap="2.5" px="2.5" pt="2" pb="2.5">
          <Avatar
            boxSize="30px"
            flexShrink={0}
            name={user.name}
            src={user.avatarUrl || undefined}
            bg="bg.hover"
            color="text.primary"
            fontSize="2xs"
            fontWeight="600"
          />
          <Box minW={0}>
            <Text fontSize="sm" fontWeight="600" color="text.primary" truncate>
              {user.name}
            </Text>
            <Text fontSize="xs" color="text.muted" truncate>
              {user.email}
            </Text>
          </Box>
        </Flex>
        <MenuSeparator />
        <MenuItem
          value="settings"
          data-cy="user-menu-settings"
          onClick={() => navigate(ROUTE_PATHS.settings)}
        >
          <Icon boxSize="15px" aria-hidden>
            <FiSettings />
          </Icon>
          {t("nav.settings")}
        </MenuItem>
        <MenuItem value="color-mode" onClick={toggleColorMode}>
          <Icon boxSize="15px" aria-hidden>
            {isDark ? <FiSun /> : <FiMoon />}
          </Icon>
          {isDark ? t("theme.switchToLight") : t("theme.switchToDark")}
        </MenuItem>
        <MenuSeparator />
        <MenuItemGroup title={t("layout.language")}>
          <MenuRadioItemGroup
            value={language}
            onValueChange={({ value }) => void changeLanguage(value)}
          >
            {languages.map((option) => (
              <MenuRadioItem
                key={option.value}
                value={option.value}
                data-cy={`user-menu-language-${option.value}`}
              >
                {option.label}
              </MenuRadioItem>
            ))}
          </MenuRadioItemGroup>
        </MenuItemGroup>
        <MenuSeparator />
        <MenuItem
          value="sign-out"
          data-cy="user-menu-sign-out"
          color="status.error.fg"
          onClick={signOut}
          disabled={isSubmitting}
        >
          <Icon boxSize="15px" color="status.error.fg" aria-hidden>
            <FiLogOut />
          </Icon>
          {t("actions.signOut")}
        </MenuItem>
        {/* Not an item: the version is read, never chosen, and stays out of
            the name of "Sair". */}
        <Box px="2.5" pt="1" pb="1.5">
          <AppVersion />
        </Box>
      </MenuContent>
    </MenuRoot>
  );
}
