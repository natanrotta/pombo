import { Box, Flex, Skeleton } from "@chakra-ui/react";

interface ChatListSkeletonProps {
  rows?: number;
}

const WIDTHS = ["55%", "40%", "65%", "45%", "50%", "35%"];

/** The conversation list while it loads: the rhythm of its lines (a round
 *  avatar, a name over a preview). */
export function ChatListSkeleton({ rows = 8 }: ChatListSkeletonProps) {
  return (
    <Box aria-hidden data-cy="chat-list-skeleton" px="1.5" py="1.5">
      {Array.from({ length: rows }, (_, row) => (
        <Flex key={row} align="center" gap="3" px="2.5" py="11px">
          <Skeleton boxSize="9" borderRadius="full" flexShrink={0} />
          <Flex direction="column" gap="2" flex="1" minW={0}>
            <Skeleton h="3" w={WIDTHS[row % WIDTHS.length]} borderRadius="sm" />
            <Skeleton
              h="2.5"
              w={WIDTHS[(row + 2) % WIDTHS.length]}
              borderRadius="sm"
            />
          </Flex>
        </Flex>
      ))}
    </Box>
  );
}
