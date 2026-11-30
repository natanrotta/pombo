import type { ReactNode } from "react";
import { Box, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";

interface SandboxQueueRowProps {
  index: number;
  total: number;
  title: string;
  status: ReactNode;
  /** Below the title. */
  children?: ReactNode;
}

/** How every row of the Sandbox send queue looks. */
export function SandboxQueueRow({
  index,
  total,
  title,
  status,
  children,
}: SandboxQueueRowProps) {
  const { t } = useTranslation("sandbox");

  return (
    <Box
      data-cy="sandbox-queue-item"
      aria-label={t("queue.item", { index, total })}
      display="grid"
      gridTemplateColumns="26px minmax(0, 1fr) auto"
      alignItems="center"
      gap={3}
      px={4.5}
      py={3.5}
      borderBottomWidth="1px"
      borderColor="border.subtle"
      _last={{ borderBottomWidth: 0 }}
    >
      <Text textStyle="numeric" fontSize="2xs" color="text.disabled">
        {String(index).padStart(2, "0")}
      </Text>

      <Flex direction="column" gap={0.5} minW={0}>
        <Text
          textStyle="numeric"
          fontSize="xs"
          color="text.primary"
          lineClamp={1}
        >
          {title}
        </Text>
        {children}
      </Flex>

      <Flex align="center" gap={2} flexShrink={0}>
        {status}
      </Flex>
    </Box>
  );
}
