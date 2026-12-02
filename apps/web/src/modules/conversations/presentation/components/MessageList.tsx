import { Fragment, type ReactNode, type RefObject } from "react";
import { Button, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { MetaErrorAction } from "@pingo/shared-types";
import { FiInbox } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { useLoadOnScroll } from "@/shared/hooks/useLoadOnScroll";
import { DaySeparator } from "@/modules/conversations/presentation/components/DaySeparator";
import { MessageBubble } from "@/modules/conversations/presentation/components/MessageBubble";
import type { ChatMessagesState } from "@/modules/conversations/presentation/hooks/useConversations";
import { dayKey } from "@/modules/conversations/presentation/utils/chatDates";
import { chatTitle } from "@/modules/conversations/presentation/utils/chatTitle";
import type {
  Chat,
  ChatMessage,
} from "@/modules/conversations/domain/entities/Conversation";

const startsDay = (date: string, previous: string | undefined): boolean =>
  previous === undefined || dayKey(date) !== dayKey(previous);

interface MessageListProps<Reply> {
  chat: Chat;
  thread: ChatMessagesState;
  /** What was written here and is not stored yet. It comes last. */
  replies: Reply[];
  renderReply: (reply: Reply) => ReactNode;
  scrollRef: RefObject<HTMLDivElement | null>;
  /** The button of a message that failed. Must be stable. */
  onErrorAction?: (action: MetaErrorAction) => void;
  /** A bubble of the type of chat for a message; null for the usual one. */
  renderMessage?: (message: ChatMessage) => ReactNode | null;
}

/** The messages of a conversation, oldest first. */
export function MessageList<Reply extends { id: string; sentAt: string }>({
  chat,
  thread,
  replies,
  renderReply,
  scrollRef,
  onErrorAction,
  renderMessage,
}: MessageListProps<Reply>) {
  const { t } = useTranslation("conversations");
  const { messages, isError, hasOlder, isLoadingOlder, loadOlder } = thread;
  // After an error only the button tries again, or it would never stop.
  const olderRef = useLoadOnScroll<HTMLDivElement>({
    scrollRef,
    enabled: hasOlder && !isLoadingOlder && !thread.isOlderError,
    onLoad: loadOlder,
  });

  return (
    // The scroll is reversed, so it starts at the newest message and stays
    // there, with no scroll code, also when older messages are added above. The
    // list inside keeps the reading order.
    <Flex
      ref={scrollRef}
      direction="column-reverse"
      flex="1"
      minH={0}
      overflowY="auto"
      p={3}
      bg="bg.sunken"
      tabIndex={0}
      role="log"
      aria-label={t("thread", { name: chatTitle(chat, t) })}
    >
      <Flex as="ol" listStyleType="none" direction="column" gap={1.5}>
        {thread.isLoading ? (
          <li>
            <SectionCardSkeleton lines={4} />
          </li>
        ) : messages.length === 0 && replies.length === 0 ? (
          <li>
            <EmptyState
              icon={FiInbox}
              title={t(isError ? "error.title" : "emptyThread.title")}
              description={t(
                isError ? "error.description" : "emptyThread.description",
              )}
              size="sm"
            />
          </li>
        ) : (
          hasOlder && (
            // It loads by itself. The button is for a keyboard, and for trying
            // again after an error. The browser keeps one visible element in
            // place when the list grows. It must be a message: this button is
            // always at the top, so the scroll would stay there and load
            // every page in a row.
            <Flex
              as="li"
              justify="center"
              ref={olderRef}
              css={{ overflowAnchor: "none" }}
            >
              <Button
                variant="ghost"
                size="xs"
                loading={isLoadingOlder}
                onClick={loadOlder}
              >
                {t("loadOlder")}
              </Button>
            </Flex>
          )
        )}
        {messages.map((message, index) => (
          <Fragment key={message.id}>
            {startsDay(message.sentAt, messages[index - 1]?.sentAt) && (
              <DaySeparator date={message.sentAt} />
            )}
            {renderMessage?.(message) ?? (
              <MessageBubble
                deviceId={chat.deviceId}
                deviceType={chat.type}
                message={message}
                isGroup={chat.isGroup}
                onErrorAction={onErrorAction}
              />
            )}
          </Fragment>
        ))}
        {replies.map((reply, index) => (
          <Fragment key={reply.id}>
            {startsDay(
              reply.sentAt,
              (replies[index - 1] ?? messages[messages.length - 1])?.sentAt,
            ) && <DaySeparator date={reply.sentAt} />}
            {renderReply(reply)}
          </Fragment>
        ))}
      </Flex>
    </Flex>
  );
}
