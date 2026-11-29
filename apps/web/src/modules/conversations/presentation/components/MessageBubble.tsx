import { memo } from "react";
import { Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { formatDateTimeShort } from "@/shared/utils/date";
import { MessageMedia } from "@/modules/conversations/presentation/components/MessageMedia";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";

interface MessageBubbleProps {
  deviceId: string;
  message: ChatMessage;
  /** Groups show who wrote each message. */
  showSender: boolean;
}

/** One message. Its content is always plain text: somebody else wrote it. */
export const MessageBubble = memo(function MessageBubble({
  deviceId,
  message,
  showSender,
}: MessageBubbleProps) {
  const { t } = useTranslation("conversations");
  const { content, fromMe, type } = message;

  const text =
    content === null
      ? t("unreadable")
      : (content.text ??
        (content.reaction
          ? content.reaction.emoji
            ? t("reaction.added", { emoji: content.reaction.emoji })
            : t("reaction.removed")
          : content.location
            ? [
                content.location.name,
                `${content.location.latitude}, ${content.location.longitude}`,
              ]
                .filter(Boolean)
                .join(" · ")
            : (content.contact?.name ??
              (content.media ? null : t(`type.${type}`)))));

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
      data-cy="chat-message"
    >
      {showSender && !fromMe && message.senderName && (
        <Text textStyle="caption" fontWeight="600" color="text.secondary">
          {message.senderName}
        </Text>
      )}
      {content?.media && <MessageMedia deviceId={deviceId} message={message} />}
      {text !== null && (
        <Text
          fontSize="sm"
          color={content === null ? "text.muted" : "text.primary"}
          whiteSpace="pre-wrap"
          wordBreak="break-word"
        >
          {text}
        </Text>
      )}
      <Text textStyle="numeric" fontSize="2xs" color="text.muted">
        {formatDateTimeShort(message.sentAt)}
      </Text>
    </Flex>
  );
});
