import { memo } from "react";
import { Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { MessageBubbleFrame } from "@/modules/conversations/presentation/components/MessageBubbleFrame";
import { MessageMedia } from "@/modules/conversations/presentation/components/MessageMedia";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";

interface MessageBubbleProps {
  deviceId: string;
  message: ChatMessage;
  /** Groups show who wrote each message. */
  isGroup: boolean;
}

/** One message. Its content is always plain text: somebody else wrote it. */
export const MessageBubble = memo(function MessageBubble({
  deviceId,
  message,
  isGroup,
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
    <MessageBubbleFrame
      fromMe={fromMe}
      sentAt={message.sentAt}
      status={message.status}
      isGroup={isGroup}
      dataCy="chat-message"
    >
      {isGroup && !fromMe && message.senderName && (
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
    </MessageBubbleFrame>
  );
});
