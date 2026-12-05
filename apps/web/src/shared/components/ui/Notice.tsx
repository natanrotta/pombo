import { memo, type ReactNode } from "react";
import { Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { FiAlertTriangle, FiInfo } from "@/shared/components/icons";

type NoticeTone = "warning" | "error" | "info";

const TONES = {
  warning: {
    bg: "status.warning.bg",
    color: "status.warning.fg",
    icon: FiAlertTriangle,
  },
  error: {
    bg: "status.error.bg",
    color: "status.error.fg",
    icon: FiAlertTriangle,
  },
  info: { bg: "status.info.bg", color: "status.info.fg", icon: FiInfo },
} as const;

interface NoticeProps {
  tone?: NoticeTone;
  title?: string;
  children: ReactNode;
  /** What fixes it, when it is one click (a button). */
  action?: ReactNode;
}

/** A tinted box for something the user must know where they are. */
export const Notice = memo(function Notice({
  tone = "warning",
  title,
  children,
  action,
}: NoticeProps) {
  const { bg, color, icon: ToneIcon } = TONES[tone];
  return (
    <Flex
      role="status"
      align="flex-start"
      gap={3}
      bg={bg}
      borderRadius="md"
      p={3}
      data-cy="notice"
    >
      <Icon color={color} mt={0.5}>
        <ToneIcon />
      </Icon>
      <Flex
        flex="1"
        minW={0}
        gap={3}
        direction={{ base: "column", md: "row" }}
        align={{ base: "flex-start", md: "center" }}
      >
        <Stack gap={0.5} flex="1" minW={0} fontSize="sm" color="text.primary">
          {title && <Text fontWeight="600">{title}</Text>}
          <Text as="div">{children}</Text>
        </Stack>
        {action}
      </Flex>
    </Flex>
  );
});
