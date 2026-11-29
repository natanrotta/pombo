import { Box, Flex, Skeleton, SkeletonCircle } from "@chakra-ui/react";
import { ShellFrame } from "@/shared/components/layout/ShellFrame";
import { navigationSections } from "@/shared/components/layout/navigation";
import { PAGE_GUTTER_TOP, PAGE_GUTTER_X } from "@/shared/constants/layout";
import { RouteContentSkeleton } from "./RouteContentSkeleton";

/**
 * Placeholder for the whole authenticated shell while the session is being
 * resolved. It renders inside the same `ShellFrame` as `AppShell`, so nothing
 * jumps when the real shell mounts.
 */
export function AppShellSkeleton() {
  return (
    <ShellFrame
      isBusy
      rail={
        <Flex direction="column" align="center" h="full" py={4} gap={4}>
          <Skeleton boxSize={8} borderRadius="lg" />
          <Flex direction="column" justify="space-between" flex={1}>
            {navigationSections.map((section) => (
              <Flex key={section.id} direction="column" gap={1}>
                {section.items.map((item) => (
                  <Skeleton key={item.to} boxSize={8} borderRadius="lg" />
                ))}
              </Flex>
            ))}
          </Flex>
          <SkeletonCircle size="8" />
        </Flex>
      }
      topBar={
        <Flex
          display={{ base: "flex", lg: "none" }}
          align="center"
          justify="space-between"
          px={4}
          py={2.5}
          borderBottomWidth="1px"
          borderColor="border.subtle"
          bg="bg.topbar"
        >
          <Flex align="center" gap={3}>
            <Skeleton boxSize="40px" borderRadius="md" />
            <Skeleton boxSize={8} borderRadius="lg" />
            <Skeleton h="14px" w="56px" borderRadius="md" />
          </Flex>
          <SkeletonCircle size="8" />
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
