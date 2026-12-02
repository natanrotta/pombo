import { memo } from "react";
import { Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { MetaErrorAction } from "@pingo/shared-types";
import { TemplateFooter } from "@/modules/templates";
import { MessageBubbleFrame } from "@/modules/conversations/presentation/components/MessageBubbleFrame";
import { MessageError } from "@/modules/conversations/presentation/components/MessageError";
import { MessageMedia } from "@/modules/conversations/presentation/components/MessageMedia";
import { MessageReactions } from "@/modules/conversations/presentation/components/MessageReactions";
import { MessageText } from "@/modules/conversations/presentation/components/MessageText";
import { messageText } from "@/modules/conversations/presentation/utils/messageText";
import type {
  ChatMessage,
  ChatRef,
} from "@/modules/conversations/domain/entities/Conversation";

interface MessageBubbleProps {
  deviceId: string;
  deviceType: ChatRef["type"];
  message: ChatMessage;
  /** Groups show who wrote each message. */
  isGroup: boolean;
  /** The button of a message that failed. Must be stable. */
  onErrorAction?: (action: MetaErrorAction) => void;
}

/** One message. Its content is always plain text: somebody else wrote it. */
export const MessageBubble = memo(function MessageBubble({
  deviceId,
  deviceType,
  message,
  isGroup,
  onErrorAction,
}: MessageBubbleProps) {
  const { t } = useTranslation("conversations");
  const { content, error, fromMe } = message;
  // Instagram: the person deleted it, and its content with it.
  const isDeleted = message.deletedAt !== null;
  const template = content?.template;
  const context = content?.instagram?.context;
  // Its error already says that it cannot be shown.
  const isReplacedByError =
    error !== null && !fromMe && message.type === "unsupported";
  const text = isDeleted
    ? t("deleted")
    : isReplacedByError
      ? null
      : messageText(message, t, deviceType);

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
          {template && (
            <Text textStyle="caption" color="text.muted" wordBreak="break-all">
              {t("template", { name: template.name })}
            </Text>
          )}
          {context && !isDeleted && (
            <Text textStyle="caption" color="text.muted">
              {t(`instagramContext.${context}`)}
            </Text>
          )}
          {content?.media && !isDeleted && (
            <MessageMedia
              deviceId={deviceId}
              deviceType={deviceType}
              message={message}
            />
          )}
          {template?.header && (
            <Text textStyle="label" color="text.primary">
              {template.header}
            </Text>
          )}
        </>
      }
      footer={
        <>
          {template && (
            <TemplateFooter
              footer={template.footer}
              buttons={template.buttons}
            />
          )}
          {message.editedAt && !isDeleted && (
            <Text textStyle="caption" color="text.muted" alignSelf="flex-end">
              {t("edited")}
            </Text>
          )}
          {error && (
            <MessageError
              error={error}
              isReceived={!fromMe}
              onAction={onErrorAction}
            />
          )}
          <MessageReactions reactions={message.reactions} />
        </>
      }
    >
      {text !== null && (
        <MessageText
          text={text}
          isMuted={content === null || isDeleted}
          plain={deviceType === "INSTAGRAM"}
        />
      )}
    </MessageBubbleFrame>
  );
});
