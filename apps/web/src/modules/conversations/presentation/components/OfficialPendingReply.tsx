import { Button, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiFile } from "@/shared/components/icons";
import { TemplatePreview } from "@/modules/templates";
import { MessageBubbleFrame } from "@/modules/conversations/presentation/components/MessageBubbleFrame";
import { MessageText } from "@/modules/conversations/presentation/components/MessageText";
import type { PendingReply } from "@/modules/conversations/presentation/hooks/usePendingReplies";
import type { InstagramReplyContent } from "@/modules/conversations/presentation/utils/instagramReplyContent";
import type { ReplyContent } from "@/modules/conversations/presentation/utils/replyContent";

interface OfficialPendingReplyProps<
  Content extends ReplyContent | InstagramReplyContent,
> {
  reply: PendingReply<Content>;
  onRetry: (reply: PendingReply<Content>) => void;
  onDiscard: (id: string) => void;
  /** Missing where there are no templates (Instagram): a closed window then
   *  means that nothing can be sent. */
  onChooseTemplate?: () => void;
}

/** A reply to Meta's APIs that is not stored yet. One it refused stays on
 *  screen. */
export function OfficialPendingReply<
  Content extends ReplyContent | InstagramReplyContent,
>({
  reply,
  onRetry,
  onDiscard,
  onChooseTemplate,
}: OfficialPendingReplyProps<Content>) {
  const { t } = useTranslation("conversations");
  const { t: tOfficial } = useTranslation("official");
  const content: ReplyContent | InstagramReplyContent = reply.content;
  const { isWindowClosed } = reply;
  const isRefused = reply.phase === "refused";
  const isUnknown = reply.phase === "unknown";
  const text =
    content.type === "text"
      ? content.text
      : content.type === "media"
        ? content.caption
        : undefined;

  return (
    <MessageBubbleFrame
      fromMe
      sentAt={reply.sentAt}
      status={isRefused ? "FAILED" : isUnknown ? "UNCERTAIN" : "PENDING"}
      isGroup={false}
      dataCy="pending-reply"
      header={
        content.type === "media" || content.type === "image" ? (
          <Flex align="center" gap={2} fontSize="sm" color="text.secondary">
            <Icon flexShrink={0} aria-hidden="true">
              <FiFile />
            </Icon>
            <Text wordBreak="break-all">
              {content.type === "media"
                ? content.media.fileName
                : content.fileName}
            </Text>
          </Flex>
        ) : content.type === "template" ? (
          <TemplatePreview
            template={content.filled.template}
            variables={content.filled.variables}
            fileName={content.filled.headerMedia?.fileName}
          />
        ) : undefined
      }
      footer={
        isRefused ? (
          <Flex direction="column" gap={2} py={1}>
            <Text textStyle="caption" color="status.error.fg">
              {!isWindowClosed
                ? t("reply.notSent")
                : onChooseTemplate
                  ? tOfficial("errors.window_closed")
                  : tOfficial("errors.reply_window_closed")}
            </Text>
            <Flex gap={2} wrap="wrap">
              {isWindowClosed && onChooseTemplate && (
                <Button size="xs" variant="outline" onClick={onChooseTemplate}>
                  {tOfficial("action.choose_template")}
                </Button>
              )}
              <Button
                size="xs"
                variant="outline"
                onClick={() => onRetry(reply)}
              >
                {t("reply.retry")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onDiscard(reply.id)}
              >
                {t("reply.discard")}
              </Button>
            </Flex>
          </Flex>
        ) : isUnknown ? (
          // It can also be in the conversation already, so nothing here says
          // that it was not sent. The same key cannot send it twice, and finds
          // its message.
          <Flex direction="column" align="flex-start" gap={2} py={1}>
            <Text textStyle="caption" color="text.muted">
              {t("reply.unknown")}
            </Text>
            <Button size="xs" variant="outline" onClick={() => onRetry(reply)}>
              {t("reply.check")}
            </Button>
          </Flex>
        ) : undefined
      }
    >
      {text ? <MessageText text={text} /> : undefined}
    </MessageBubbleFrame>
  );
}
