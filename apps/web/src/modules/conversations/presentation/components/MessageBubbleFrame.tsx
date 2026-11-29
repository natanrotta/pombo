import type { ReactNode } from "react";
import { Flex, Text } from "@chakra-ui/react";
import { formatTime } from "@/shared/utils/date";
import { MessageStatusIcon, type MessageStatus } from "@/modules/messaging";

interface MessageBubbleFrameProps {
  fromMe: boolean;
  sentAt: string;
  /** Only for what we sent, when it is known. */
  status: MessageStatus | null;
  isGroup: boolean;
  dataCy: string;
  /** Above the text: who wrote it, a file. */
  header?: ReactNode;
  /** Below everything: a problem, a button. */
  footer?: ReactNode;
  /** The text. The time sits next to it when there is room, as in WhatsApp. */
  children?: ReactNode;
}

/** What every bubble shares: the side, the time and how far it got. */
export function MessageBubbleFrame({
  fromMe,
  sentAt,
  status,
  isGroup,
  dataCy,
  header,
  footer,
  children,
}: MessageBubbleFrameProps) {
  return (
    <Flex
      as="li"
      direction="column"
      gap={1}
      alignSelf={fromMe ? "flex-end" : "flex-start"}
      maxW={{ base: "88%", md: "72%" }}
      px={3}
      py={1.5}
      bg={fromMe ? "bg.active" : "bg.surface"}
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="lg"
      borderTopRightRadius={fromMe ? "xs" : undefined}
      borderTopLeftRadius={fromMe ? undefined : "xs"}
      data-cy={dataCy}
    >
      {header}
      <Flex wrap="wrap" align="flex-end" justify="flex-end" columnGap={3}>
        {children}
        <Flex align="center" gap={1} flexShrink={0}>
          <Text textStyle="numeric" fontSize="2xs" color="text.muted">
            {formatTime(sentAt)}
          </Text>
          {status && <MessageStatusIcon status={status} isGroup={isGroup} />}
        </Flex>
      </Flex>
      {footer}
    </Flex>
  );
}
