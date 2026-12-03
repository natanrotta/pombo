import { memo, type ReactNode } from "react";
import { Flex, Text } from "@chakra-ui/react";

interface InfoRowProps {
  label: string;
  value: string;
  /** Optional trailing control (a copy button) at the end of the value line. */
  action?: ReactNode;
  /** Draw the value in Geist Mono (IDs, numbers people copy). */
  isMono?: boolean;
}

/** A read-only value (`.ro`): a small muted label over the value, on a quiet
 *  gray box, with an optional action at the end of the value line. */
export const InfoRow = memo(function InfoRow({
  label,
  value,
  action,
  isMono = false,
}: InfoRowProps) {
  return (
    <Flex
      direction="column"
      gap="0.5"
      px="3"
      py="2"
      minW={0}
      bg="bg.sunken"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="lg"
    >
      <Text fontSize="xs" color="text.muted">
        {label}
      </Text>
      <Flex align="center" gap="1" minW={0} minH="6">
        <Text
          flex="1"
          minW={0}
          truncate
          title={value}
          fontSize="sm"
          fontWeight="500"
          color="text.primary"
          textStyle={isMono ? "mono" : undefined}
        >
          {value}
        </Text>
        {action}
      </Flex>
    </Flex>
  );
});
