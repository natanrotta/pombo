import type { ReactNode, Ref } from "react";
import { Box, Flex } from "@chakra-ui/react";
import { SkyBackdrop } from "@/shared/components/layout/SkyBackdrop";
import { FRAME_INSET, RAIL_WIDTH } from "@/shared/constants/layout";

interface ShellFrameProps {
  rail: ReactNode;
  /** Above the scroll area: the phone's top bar. */
  topBar: ReactNode;
  children: ReactNode;
  mainRef?: Ref<HTMLDivElement>;
  isBusy?: boolean;
}

/**
 * The authenticated frame, shared by `AppShell` and its skeleton. From `lg` up
 * it IS the screen: a glass sheet over the sky, the icon rail on the glass and a
 * white content panel beside it. Nothing scrolls the window there; `main` is
 * the only scroll root. Phones keep the window scroll.
 */
export function ShellFrame({
  rail,
  topBar,
  children,
  mainRef,
  isBusy,
}: ShellFrameProps) {
  return (
    <Flex
      minH="100dvh"
      h={{ lg: "100dvh" }}
      overflow={{ lg: "hidden" }}
      position="relative"
      p={{ base: 0, lg: FRAME_INSET }}
      aria-busy={isBusy || undefined}
    >
      <SkyBackdrop display={{ base: "none", lg: "block" }} />
      {/* The glass is a background layer, never an ancestor: an ancestor with
          `backdrop-filter` becomes the containing block of every fixed overlay. */}
      <Box
        aria-hidden
        display={{ base: "none", lg: "block" }}
        position="absolute"
        inset={FRAME_INSET}
        borderRadius="3xl"
        bg="bg.frame"
        borderWidth="1px"
        borderColor="border.glass"
        boxShadow="glass"
        backdropFilter="blur(18px) saturate(1.2)"
        pointerEvents="none"
      />

      <Box
        as="aside"
        display={{ base: "none", lg: "block" }}
        position="relative"
        w={RAIL_WIDTH}
        h="full"
        flexShrink={0}
      >
        {rail}
      </Box>

      {/* `overflow: clip` rounds the corners without becoming a scroll
          container, so the phone's sticky top bar still works. */}
      <Flex
        direction="column"
        flex="1"
        minW={0}
        minH={0}
        position="relative"
        bg={{ base: "bg.canvas", lg: "bg.shell" }}
        m={{ base: 0, lg: 2 }}
        ml={0}
        borderRadius={{ base: 0, lg: "2xl" }}
        boxShadow={{ base: "none", lg: "frame" }}
        overflow="clip"
      >
        {topBar}
        <Box
          as="main"
          ref={mainRef}
          data-app-scroll=""
          flex={{ lg: "1" }}
          minH={{ lg: 0 }}
          overflowY={{ lg: "auto" }}
        >
          {children}
        </Box>
      </Flex>
    </Flex>
  );
}
