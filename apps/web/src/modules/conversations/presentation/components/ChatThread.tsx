import { Fragment, useCallback, useRef } from "react";
import { Button, Flex, Icon, IconButton, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiArrowLeft, FiCheck, FiInbox } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { useLoadOnScroll } from "@/shared/hooks/useLoadOnScroll";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatPhoneDisplay } from "@/shared/utils/phone";
import { MessageBubble } from "@/modules/conversations/presentation/components/MessageBubble";
import { DeviceLabel } from "@/modules/conversations/presentation/components/DeviceLabel";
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
  deviceName: string;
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
  deviceName,
  deviceStatus,
  chat,
  onBack,
}: ChatThreadProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const { showSuccess } = useNotify();
  const {
    messages,
    isLoading,
    isError,
    hasOlder,
    isLoadingOlder,
    isOlderError,
    loadOlder,
  } = useChatMessages(deviceId, chat.jid);
  const markRead = useMarkChatRead(deviceId);
  const { replies, send, retry, settle } = useReplies(deviceId, chat.jid);
  const scrollRef = useRef<HTMLDivElement>(null);
  // After an error only the button tries again, or it would never stop.
  const olderRef = useLoadOnScroll<HTMLDivElement>({
    scrollRef,
    enabled: hasOlder && !isLoadingOlder && !isOlderError,
    onLoad: loadOlder,
  });

  const handleSend = useCallback(
    (text: string) => {
      send(text);
      // The scroll is reversed: 0 is the newest message.
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    },
    [send],
  );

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
          <Flex align="center" columnGap={2} wrap="wrap" minW={0}>
            {chat.name && chat.phone && (
              <Text textStyle="numeric" fontSize="xs" color="text.muted">
                {formatPhoneDisplay(chat.phone)}
              </Text>
            )}
            <DeviceLabel name={deviceName} />
          </Flex>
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
          there, with no scroll code, also when older messages are added above.
          The list inside keeps the reading order. */}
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
          {isLoading ? (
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
