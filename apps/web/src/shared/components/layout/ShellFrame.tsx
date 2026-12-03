import type { ReactNode } from "react";
import { Box, Flex, useMediaQuery } from "@chakra-ui/react";
import { WIDE_SHELL_QUERY } from "@/shared/constants/layout";

interface ShellFrameProps {
  /** Beside the panel, from `WIDE_SHELL_QUERY` up. */
  rail: ReactNode;
  /** Under the panel, below it. */
  bottomNav: ReactNode;
  children: ReactNode;
  isBusy?: boolean;
}

const BACKDROP =
  "radial-gradient(1200px 600px at 0% 0%, {colors.bg.backdrop-glow} 0%, {colors.bg.backdrop} 60%)";

/**
 * The authenticated frame, shared by `AppShell` and its skeleton: the content
 * panel on the dark backdrop, with the rail beside it on a wide screen and the
 * bottom navigation under it on a narrow one. It is exactly the screen, so the
 * page never scrolls: `main` (`data-app-scroll`) is the only scroll root. It
 * is a flex column, so a page can fill the height left to it (the inbox).
 */
export function ShellFrame({
  rail,
  bottomNav,
  children,
  isBusy,
}: ShellFrameProps) {
  // Read on the first render, so the wrong navigation never flashes.
  const [isWide] = useMediaQuery([WIDE_SHELL_QUERY], { ssr: false });

  return (
    <Flex
      data-app-shell=""
      data-layout={isWide ? "wide" : "narrow"}
      direction={isWide ? "row" : "column"}
      h="100dvh"
      overflow="hidden"
      bg="bg.backdrop"
      backgroundImage={BACKDROP}
      pt={isWide ? "22px" : 2}
      pe={isWide ? 5 : 2}
      pb={isWide ? 5 : 0}
      ps={isWide ? 0 : 2}
      aria-busy={isBusy || undefined}
    >
      {isWide && rail}
      <Flex
        direction="column"
        flex="1"
        minW={0}
        minH={0}
        bg="bg.shell"
        borderRadius="2xl"
        overflow="hidden"
      >
        <Box
          as="main"
          data-app-scroll=""
          display="flex"
          flexDirection="column"
          flex="1"
          minH={0}
          overflowY="auto"
          overscrollBehavior="contain"
          bg="bg.canvas"
        >
          {children}
        </Box>
      </Flex>
      {!isWide && bottomNav}
    </Flex>
  );
}
