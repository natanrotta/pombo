import type { ReactNode } from "react";
import { Flex, Text } from "@chakra-ui/react";
import { formatDateTimeShort } from "@/shared/utils/date";
import { MessageStatusIcon, type MessageStatus } from "@/modules/messaging";

interface MessageBubbleFrameProps {
  fromMe: boolean;
  sentAt: string;
  /** Only for what we sent, when it is known. */
  status: MessageStatus | null;
  isGroup: boolean;
  dataCy: string;
  children: ReactNode;
}

/** What every bubble shares: the side, the time and how far it got. */
export function MessageBubbleFrame({
  fromMe,
  sentAt,
  status,
  isGroup,
  dataCy,
  children,
}: MessageBubbleFrameProps) {
  return (
    <Flex
      as="li"
      direction="column"
      gap={1.5}
      alignSelf={fromMe ? "flex-end" : "flex-start"}
      maxW={{ base: "88%", md: "72%" }}
      px={3}
      py={2}
      bg={fromMe ? "bg.active" : "bg.surface"}
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="lg"
      data-cy={dataCy}
    >
      {children}
      <Flex align="center" justify={fromMe ? "flex-end" : "flex-start"} gap={1}>
        <Text textStyle="numeric" fontSize="2xs" color="text.muted">
          {formatDateTimeShort(sentAt)}
        </Text>
        {status && <MessageStatusIcon status={status} isGroup={isGroup} />}
      </Flex>
    </Flex>
  );
}
