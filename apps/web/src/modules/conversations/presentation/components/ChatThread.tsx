import { Fragment, useCallback, useRef } from "react";
import { Button, Flex, Icon, IconButton, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiArrowLeft, FiCheck, FiInbox } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatPhoneDisplay } from "@/shared/utils/phone";
import { MessageBubble } from "@/modules/conversations/presentation/components/MessageBubble";
import { DaySeparator } from "@/modules/conversations/presentation/components/DaySeparator";
import { PendingReply } from "@/modules/conversations/presentation/components/PendingReply";
import { ReplyComposer } from "@/modules/conversations/presentation/components/ReplyComposer";
import {
  useChatMessages,
  useMarkChatRead,
} from "@/modules/conversations/presentation/hooks/useConversations";
import { useReplies } from "@/modules/conversations/presentation/hooks/useReplies";
import { dayKey } from "@/modules/conversations/presentation/utils/chatDates";
import { chatTitle } from "@/modules/conversations/presentation/utils/chatTitle";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";
import type { DeviceStatus } from "@/modules/devices";

interface ChatThreadProps {
  deviceId: string;
  deviceStatus: DeviceStatus;
  chat: Chat;
  /** Phones show one panel at a time. */
  onBack: () => void;
}

const startsDay = (date: string, previous: string | undefined): boolean =>
  previous === undefined || dayKey(date) !== dayKey(previous);

/** One open conversation. Mount it with the chat as `key`: its pending replies
 *  and its draft belong to that chat only. */
export function ChatThread({
  deviceId,
  deviceStatus,
  chat,
  onBack,
}: ChatThreadProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const { showSuccess } = useNotify();
  const messagesQuery = useChatMessages(deviceId, chat.jid);
  const markRead = useMarkChatRead(deviceId);
  const { replies, send, retry, settle } = useReplies(deviceId, chat.jid);
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleSend = useCallback(
    (text: string) => {
      send(text);
      // The scroll is reversed: 0 is the newest message.
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    },
    [send],
  );

  // The API answers with the newest first.
  const messages = (
    messagesQuery.data?.pages.flatMap((page) => page.messages) ?? []
  ).reverse();
  const title = chatTitle(chat);

  return (
    <Flex direction="column" h="full" minH={0} data-cy="chat-thread">
      <Flex
        align="center"
        gap={2}
        px={3}
        py={2.5}
        borderBottomWidth="1px"
        borderColor="border.subtle"
      >
        <IconButton
          display={{ base: "inline-flex", lg: "none" }}
          variant="ghost"
          aria-label={tc("actions.back")}
          onClick={onBack}
        >
          <Icon>
            <FiArrowLeft />
          </Icon>
        </IconButton>
        <Flex direction="column" flex="1" minW={0}>
          <Text as="h2" textStyle="title" color="text.primary" lineClamp={1}>
            {title}
          </Text>
          {chat.name && chat.phone && (
            <Text textStyle="numeric" fontSize="xs" color="text.muted">
              {formatPhoneDisplay(chat.phone)}
            </Text>
          )}
        </Flex>
        <Button
          variant="outline"
          size="xs"
          loading={markRead.isPending}
          onClick={() =>
            markRead.mutate(chat.jid, {
              onSuccess: ({ read }) =>
                showSuccess(t("markRead.done", { count: read })),
            })
          }
        >
          <Icon>
            <FiCheck />
          </Icon>
          {t("markRead.action")}
        </Button>
      </Flex>

      {/* The scroll is reversed, so it starts at the newest message and stays
          there, with no scroll code. The list inside keeps the reading order. */}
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
        aria-label={t("thread", { name: title })}
      >
        <Flex as="ol" listStyleType="none" direction="column" gap={1.5}>
          {messagesQuery.isLoading ? (
            <li>
              <SectionCardSkeleton lines={4} />
            </li>
          ) : messages.length === 0 && replies.length === 0 ? (
            <li>
              <EmptyState
                icon={FiInbox}
                title={t(
                  messagesQuery.isError ? "error.title" : "emptyThread.title",
                )}
                description={t(
                  messagesQuery.isError
                    ? "error.description"
                    : "emptyThread.description",
                )}
                size="sm"
              />
            </li>
          ) : (
            messagesQuery.hasNextPage && (
              <Flex as="li" justify="center">
                <Button
                  variant="ghost"
                  size="xs"
                  loading={messagesQuery.isFetchingNextPage}
                  onClick={() => void messagesQuery.fetchNextPage()}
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
              <MessageBubble
                deviceId={deviceId}
                message={message}
                isGroup={chat.isGroup}
              />
            </Fragment>
          ))}
          {replies.map((reply, index) => (
            <Fragment key={reply.id}>
              {startsDay(
                reply.sentAt,
                (replies[index - 1] ?? messages[messages.length - 1])?.sentAt,
              ) && <DaySeparator date={reply.sentAt} />}
              <PendingReply
                reply={reply}
                isGroup={chat.isGroup}
                onSent={settle}
                onRetry={retry}
              />
            </Fragment>
          ))}
        </Flex>
      </Flex>

      <ReplyComposer deviceStatus={deviceStatus} onSend={handleSend} />
    </Flex>
  );
}
