import { Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router-dom";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { BrandMark } from "@/shared/components/layout/BrandMark";
import { SidebarNavItems } from "@/shared/components/layout/SidebarNavItems";
import { SidebarUserMenu } from "@/shared/components/layout/SidebarUserMenu";

/** `rail`: the desktop column of icons. `drawer`: icons with labels, on phones. */
export type SidebarVariant = "rail" | "drawer";

interface SidebarNavProps {
  variant: SidebarVariant;
  onNavigate?: () => void;
}

export function SidebarNav({ variant, onNavigate }: SidebarNavProps) {
  const { t } = useTranslation("common");
  const isRail = variant === "rail";

  return (
    <Flex
      direction="column"
      align={isRail ? "center" : "stretch"}
      h="full"
      px={isRail ? 0 : 3}
      py={4}
      gap={4}
    >
      <Flex
        asChild
        borderRadius="lg"
        _focusVisible={{
          outline: "2px solid",
          outlineColor: "border.focus",
          outlineOffset: "2px",
        }}
      >
        {/* Brand-qualified: the list below has its own "Devices" link, and two
            links with one name are indistinguishable to a screen reader. */}
        <NavLink
          to={ROUTE_PATHS.devices}
          onClick={onNavigate}
          aria-label={`${t("platform.name")} — ${t("nav.devices")}`}
        >
          <BrandMark showName={!isRail} />
        </NavLink>
      </Flex>

      <SidebarNavItems variant={variant} onNavigate={onNavigate} />
      <SidebarUserMenu variant={variant} />
    </Flex>
  );
}
