import { Box, type BoxProps } from "@chakra-ui/react";
import { APP_VERSION } from "@/shared/appVersion";

/** The running web build stamp (`vX.Y` / commit sha in prod) as a muted inline
 *  label, shown at the end of the user menu. Its own clicks are
 *  swallowed so tapping the version never triggers a surrounding action.
 *  Layout props (e.g. `ml="auto"`) are forwarded. */
export function AppVersion(props: BoxProps) {
  return (
    <Box
      as="span"
      data-cy="app-version"
      title={APP_VERSION}
      fontSize="2xs"
      fontWeight="normal"
      color="text.muted"
      whiteSpace="nowrap"
      onClick={(e) => e.stopPropagation()}
      {...props}
    >
      {APP_VERSION}
    </Box>
  );
}
