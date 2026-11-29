import { memo } from "react";
import { Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { MessageBubbleFrame } from "@/modules/conversations/presentation/components/MessageBubbleFrame";
import { MessageMedia } from "@/modules/conversations/presentation/components/MessageMedia";
import { MessageText } from "@/modules/conversations/presentation/components/MessageText";
import { messageText } from "@/modules/conversations/presentation/utils/messageText";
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
  const { content, fromMe } = message;
  const text = messageText(message, t);

  return (
    <MessageBubbleFrame
      fromMe={fromMe}
      sentAt={message.sentAt}
      status={message.status}
      isGroup={isGroup}
      dataCy="chat-message"
      header={
        <>
          {isGroup && !fromMe && message.senderName && (
            <Text textStyle="caption" fontWeight="600" color="text.secondary">
              {message.senderName}
            </Text>
          )}
          {content?.media && (
            <MessageMedia deviceId={deviceId} message={message} />
          )}
        </>
      }
    >
      {text !== null && <MessageText text={text} isMuted={content === null} />}
    </MessageBubbleFrame>
  );
});
