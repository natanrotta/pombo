import { useEffect, useRef, type PropsWithChildren } from "react";
import { Box, useDisclosure } from "@chakra-ui/react";
import { useLocation } from "react-router-dom";
import { DrawerBody, DrawerContent, DrawerRoot } from "@/components/ui/drawer";
import { MobileBottomNav } from "@/shared/components/layout/MobileBottomNav";
import { MobileHeader } from "@/shared/components/layout/MobileHeader";
import { ShellFrame } from "@/shared/components/layout/ShellFrame";
import { SidebarNav } from "@/shared/components/layout/SidebarNav";
import {
  DRAWER_WIDTH,
  PAGE_GUTTER_TOP,
  PAGE_GUTTER_X,
} from "@/shared/constants/layout";

export function AppShell({ children }: PropsWithChildren) {
  const { open: isOpen, onOpen, onClose } = useDisclosure();
  const { pathname } = useLocation();

  // `main` outlives route changes, so it would keep the previous page's scroll.
  const mainRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [pathname]);

  return (
    <>
      <ShellFrame
        mainRef={mainRef}
        rail={<SidebarNav variant="rail" />}
        topBar={<MobileHeader onOpenSidebar={onOpen} />}
      >
        <Box
          px={PAGE_GUTTER_X}
          pt={PAGE_GUTTER_TOP}
          // Clears the floating bottom nav on phones.
          pb={{ base: "calc(env(safe-area-inset-bottom) + 96px)", lg: 6 }}
        >
          {children}
        </Box>
      </ShellFrame>

      <DrawerRoot
        open={isOpen}
        placement="start"
        onOpenChange={({ open }) => {
          if (!open) onClose();
        }}
      >
        <DrawerContent maxW={DRAWER_WIDTH}>
          <DrawerBody p={0}>
            <SidebarNav variant="drawer" onNavigate={onClose} />
          </DrawerBody>
        </DrawerContent>
      </DrawerRoot>

      <MobileBottomNav />
    </>
  );
}
