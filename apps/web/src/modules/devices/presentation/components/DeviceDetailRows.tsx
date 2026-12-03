import { memo, type ReactNode } from "react";
import { Box, Flex, Text } from "@chakra-ui/react";
import { CopyButton } from "@/shared/components/ui/CopyButton";

export interface DeviceDetailRow {
  key: string;
  label: string;
  value: ReactNode;
  /** A quieter second line under the value. */
  hint?: string;
  isMono?: boolean;
  /** The accessible name of a copy button after the value (IDs). */
  copyLabel?: string;
  /** What the copy button copies, when the value is not a plain string. */
  copyValue?: string;
}

interface DeviceDetailRowsProps {
  rows: DeviceDetailRow[];
}

/** Read-only lines of a card: the label in gray on the left, the value on the
 *  right, split by hairlines ("Número ……… +55 (48) 8879-4027"). */
export const DeviceDetailRows = memo(function DeviceDetailRows({
  rows,
}: DeviceDetailRowsProps) {
  return (
    <Box as="dl" m="0">
      {rows.map((row) => (
        <Flex
          key={row.key}
          align="center"
          justify="space-between"
          gap="4"
          px="4"
          py="3"
          minH="52px"
          _notFirst={{ borderTopWidth: "1px", borderColor: "border.subtle" }}
          data-cy={`device-row-${row.key}`}
        >
          <Text as="dt" fontSize="sm" color="text.muted" flexShrink={0}>
            {row.label}
          </Text>
          <Flex as="dd" align="center" gap="1" minW={0} m="0">
            <Box minW={0} textAlign="end" lineHeight="1.35">
              <Text
                fontSize="sm"
                fontWeight="500"
                color="text.primary"
                truncate
                textStyle={row.isMono ? "mono" : undefined}
              >
                {row.value}
              </Text>
              {row.hint ? (
                <Text fontSize="xs" color="text.muted" textStyle="mono">
                  {row.hint}
                </Text>
              ) : null}
            </Box>
            {row.copyLabel ? (
              <CopyButton
                size="2xs"
                value={
                  row.copyValue ??
                  (typeof row.value === "string" ? row.value : "")
                }
                ariaLabel={row.copyLabel}
              />
            ) : null}
          </Flex>
        </Flex>
      ))}
    </Box>
  );
});
