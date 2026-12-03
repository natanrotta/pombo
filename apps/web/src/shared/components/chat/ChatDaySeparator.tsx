import { chakra } from "@chakra-ui/react";

interface ChatDaySeparatorProps {
  /** The day, already worded by the caller ("Hoje", "Ontem", "12 de março"). */
  label: string;
}

/** The day between two messages (`.dsep`): a quiet label between two
 *  hairlines. */
export function ChatDaySeparator({ label }: ChatDaySeparatorProps) {
  const line = {
    content: '""',
    flex: "1",
    h: "1px",
    bg: "chat.in-border",
  } as const;

  return (
    <chakra.div
      role="separator"
      aria-label={label}
      data-cy="chat-day-separator"
      display="flex"
      alignItems="center"
      gap="3"
      mt="3.5"
      mb="2.5"
      fontSize="xs"
      fontWeight="500"
      color="chat.meta"
      _before={line}
      _after={line}
    >
      {label}
    </chakra.div>
  );
}
