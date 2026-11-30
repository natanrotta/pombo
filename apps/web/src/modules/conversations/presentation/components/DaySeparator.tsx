import { Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { dayLabel } from "@/modules/conversations/presentation/utils/chatDates";

/** Where a day starts in a conversation. The bubbles show only the time. */
export function DaySeparator({ date }: { date: string }) {
  const { t } = useTranslation("conversations");
  return (
    <Flex
      as="li"
      justify="center"
      py={1}
      data-cy="day-separator"
      // It moves up with the older messages, so it cannot hold the scroll (see
      // ChatThread).
      css={{ overflowAnchor: "none" }}
    >
      <Text
        textStyle="caption"
        color="text.secondary"
        bg="bg.surface"
        borderWidth="1px"
        borderColor="border.subtle"
        borderRadius="full"
        px={3}
        py={0.5}
      >
        {dayLabel(date, t, new Date())}
      </Text>
    </Flex>
  );
}
