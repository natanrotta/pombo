import { Box } from "@chakra-ui/react";

/** The dot on a navigation item over the backdrop. Decorative: the item's
 *  name says it (`nav.withUnread`). */
export function UnreadDot() {
  return (
    <Box
      aria-hidden
      data-cy="nav-unread-dot"
      position="absolute"
      top="7px"
      right="7px"
      boxSize="8px"
      borderRadius="full"
      bg="status.success.onInk"
      boxShadow="0 0 0 2px {colors.bg.backdrop}"
    />
  );
}
