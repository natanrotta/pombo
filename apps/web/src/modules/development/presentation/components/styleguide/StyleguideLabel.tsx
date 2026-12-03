import type { ReactNode } from "react";
import { Text } from "@chakra-ui/react";

/** The caption under a specimen of the styleguide. */
export function StyleguideLabel({ children }: { children: ReactNode }) {
  return (
    <Text textStyle="caption" color="text.muted">
      {children}
    </Text>
  );
}
