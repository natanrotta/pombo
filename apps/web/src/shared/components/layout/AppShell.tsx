import type { PropsWithChildren } from "react";
import { Flex } from "@chakra-ui/react";
import { AppRail } from "@/shared/components/layout/AppRail";
import { MobileBottomNav } from "@/shared/components/layout/MobileBottomNav";
import { ShellFrame } from "@/shared/components/layout/ShellFrame";
import { PAGE_GUTTER_TOP, PAGE_GUTTER_X } from "@/shared/constants/layout";

interface AppShellProps extends PropsWithChildren {
  /** A chat of the account has a message not read: the dot on Conversas. */
  hasUnread?: boolean;
}

export function AppShell({ children, hasUnread = false }: AppShellProps) {
  return (
    <ShellFrame
      rail={<AppRail hasUnread={hasUnread} />}
      bottomNav={<MobileBottomNav hasUnread={hasUnread} />}
    >
      {/* At least the height of `main` and taller with the page: a page that
          grows into the space left (the inbox) fills the panel exactly. */}
      <Flex
        direction="column"
        flex="1 0 auto"
        px={PAGE_GUTTER_X}
        pt={PAGE_GUTTER_TOP}
        pb={6}
      >
        {children}
      </Flex>
    </ShellFrame>
  );
}
