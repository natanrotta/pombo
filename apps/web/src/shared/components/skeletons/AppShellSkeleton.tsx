import { Box, Flex, type BoxProps } from "@chakra-ui/react";
import { ShellFrame } from "@/shared/components/layout/ShellFrame";
import { navigationItems } from "@/shared/components/layout/navigation";
import {
  PAGE_GUTTER_TOP,
  PAGE_GUTTER_X,
  RAIL_WIDTH,
} from "@/shared/constants/layout";
import { RouteContentSkeleton } from "./RouteContentSkeleton";

/**
 * Placeholder for the whole authenticated shell while the session is being
 * resolved. It renders inside the same `ShellFrame` as `AppShell`, with the
 * rail's and the bottom bar's shapes, so nothing jumps when the real shell
 * mounts.
 */
export function AppShellSkeleton() {
  return (
    <ShellFrame
      isBusy
      rail={
        <Flex w={RAIL_WIDTH} flexShrink={0} direction="column" align="center">
          <Placeholder boxSize={9} borderRadius="lg" mt={2} />
          <Flex direction="column" gap={2} mt="26px">
            {navigationItems.map((item) => (
              <Placeholder key={item.id} boxSize="44px" />
            ))}
          </Flex>
          <Box flex="1" />
          <Placeholder boxSize={9} mb={2} />
        </Flex>
      }
      bottomNav={
        <Flex
          align="center"
          gap={2}
          px={1}
          pt={2}
          pb="calc(env(safe-area-inset-bottom) + 8px)"
        >
          <Flex flex="1" justify="space-around">
            {navigationItems.map((item) => (
              <Placeholder key={item.id} w={12} h={10} />
            ))}
          </Flex>
          <Placeholder boxSize={9} />
        </Flex>
      }
    >
      {/* The content placeholder carries RouteContentSkeleton's reveal delay:
          a quick session check shows only the frame. */}
      <Box px={PAGE_GUTTER_X} pt={PAGE_GUTTER_TOP}>
        <RouteContentSkeleton />
      </Box>
    </ShellFrame>
  );
}

/** A quiet shape on the backdrop: the skeleton's shimmer is for the panel. */
function Placeholder(props: BoxProps) {
  return <Box bg="bg.rail" borderRadius="full" {...props} />;
}
