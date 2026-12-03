import { memo } from "react";
import { Box, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiAtSign, FiClock, FiMessageCircle } from "@/shared/components/icons";
import { ChatAvatar } from "@/shared/components/ui/ChatAvatar";
import { CountBadge } from "@/shared/components/ui/CountBadge";
import { DEVICE_CAPABILITIES } from "@/modules/devices";
import { MessageStatusIcon } from "@/modules/messaging";
import { listDate } from "@/modules/conversations/presentation/utils/chatDates";
import { chatTitle } from "@/modules/conversations/presentation/utils/chatTitle";
import { messageText } from "@/modules/conversations/presentation/utils/messageText";
import { waitingTime } from "@/modules/conversations/presentation/utils/waitingTime";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

interface ChatListRowProps {
  chat: Chat;
  /** The id of the option, for the list's `aria-activedescendant`. */
  optionId: string;
  /** Its place in the list, from 1 (only some lines are in the page). */
  position: number;
  /** How many lines the list has; -1 while more pages exist. */
  setSize: number;
  /** Missing only until the list of devices is up to date. */
  deviceName: string | undefined;
  /** The open chat. */
  isSelected: boolean;
  /** Where the keyboard is in the list. */
  isActive: boolean;
  /** The server's clock, to count a wait. */
  now: number;
  onOpen: (chat: Chat) => void;
  onHover: (chat: Chat) => void;
}

/** One line of the conversation list (`.ci`): who, how long they wait (or
 *  when the last message was), what it says, and how much is unread. */
export const ChatListRow = memo(function ChatListRow({
  chat,
  optionId,
  position,
  setSize,
  deviceName,
  isSelected,
  isActive,
  now,
  onOpen,
  onHover,
}: ChatListRowProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  // The open chat is being read: as on WhatsApp, its line shows no count,
  // also in the moment before a message that just came is marked.
  const unread =
    DEVICE_CAPABILITIES[chat.type].showsUnread && !isSelected
      ? chat.unreadCount
      : 0;
  const quiet = isSelected ? "text.secondary" : "text.muted";
  const channel = tc(`deviceType.${chat.type}`);

  return (
    <Box
      id={optionId}
      role="option"
      aria-selected={isSelected}
      aria-posinset={position}
      aria-setsize={setSize}
      data-active={isActive || undefined}
      data-cy="chat-list-row"
      onClick={() => onOpen(chat)}
      onMouseEnter={() => onHover(chat)}
      display="flex"
      alignItems="center"
      gap={3}
      px="2.5"
      py="11px"
      borderRadius="10px"
      cursor="pointer"
      data-selected={isSelected || undefined}
      bg={isSelected ? "bg.selected" : "transparent"}
      transition="background-color 120ms ease"
      _hover={{ bg: isSelected ? "bg.selected" : "bg.hover" }}
    >
      <ChatAvatar
        name={chat.isGroup ? null : chat.name}
        src={chat.avatarUrl}
        isGroup={chat.isGroup}
        channel={chat.type}
        channelLabel={
          deviceName ? t("channelOf", { channel, device: deviceName }) : channel
        }
      />
      <Flex direction="column" gap="2px" flex="1" minW={0}>
        <Flex align="center" gap={2} minW={0}>
          <Text
            flex="1"
            minW={0}
            fontSize="sm"
            fontWeight={unread > 0 ? "600" : "500"}
            color="text.primary"
            truncate
          >
            {chat.isGroup && (
              <chakra.span srOnly>{`${t("group")}: `}</chakra.span>
            )}
            {chatTitle(chat, t)}
          </Text>
          <LineTime chat={chat} now={now} color={quiet} />
        </Flex>
        <Flex align="center" gap="5px" minW={0}>
          {chat.hasPostMessages && <PostMark chat={chat} />}
          <LastMessage chat={chat} isUnread={unread > 0} color={quiet} />
          {unread > 0 ? (
            <>
              {/* The number for the eye, the words for a screen reader: a
                  label on a plain span is not read inside an option. */}
              <Box as="span" display="contents" aria-hidden="true">
                <CountBadge count={unread} />
              </Box>
              <chakra.span srOnly>{t("unread", { count: unread })}</chakra.span>
            </>
          ) : null}
        </Flex>
      </Flex>
    </Box>
  );
});

/** How long the person waits, in place of the time; or the time. */
function LineTime({
  chat,
  now,
  color,
}: {
  chat: Chat;
  now: number;
  color: string;
}) {
  const { t } = useTranslation("conversations");
  if (chat.waitingSince) {
    const time = waitingTime(chat.waitingSince, now, t);
    return (
      <Flex
        as="span"
        align="center"
        gap={1}
        flexShrink={0}
        color="status.warning.fg"
        fontSize="2xs"
        fontWeight="600"
        textStyle="numeric"
      >
        <Icon boxSize="13px" aria-hidden>
          <FiClock />
        </Icon>
        <span aria-hidden="true">{time}</span>
        <chakra.span srOnly>{t("waiting.label", { time })}</chakra.span>
      </Flex>
    );
  }
  if (!chat.lastMessageAt) return null;
  return (
    <Text
      as="span"
      flexShrink={0}
      fontSize="2xs"
      color={color}
      textStyle="numeric"
    >
      {listDate(chat.lastMessageAt, t, new Date(now))}
    </Text>
  );
}

/** The chat has an Instagram comment or mention (the "Mídias" tab). */
function PostMark({ chat }: { chat: Chat }) {
  const { t } = useTranslation("conversations");
  const type = chat.lastMessage?.type;
  const kind =
    type === "mention" ? "mention" : type === "comment" ? "comment" : "posts";
  const label = t(`kind.${kind}`);
  return (
    <Flex
      as="span"
      role="img"
      aria-label={label}
      title={label}
      align="center"
      justify="center"
      boxSize="18px"
      flexShrink={0}
      borderRadius="5px"
      bg="bg.hover"
      color="text.secondary"
    >
      <Icon boxSize={3}>
        {kind === "mention" ? <FiAtSign /> : <FiMessageCircle />}
      </Icon>
    </Flex>
  );
}

/** One line: how far it got, who wrote it (in a group) and what it says. */
function LastMessage({
  chat,
  isUnread,
  color,
}: {
  chat: Chat;
  isUnread: boolean;
  color: string;
}) {
  const { t } = useTranslation("conversations");
  const { lastMessage } = chat;
  if (!lastMessage) {
    return (
      <Text flex="1" minW={0} fontSize="xs" color={color} truncate>
        {t("noMessages")}
      </Text>
    );
  }

  const author = !chat.isGroup
    ? null
    : lastMessage.fromMe
      ? t("you")
      : lastMessage.senderName;
  const text =
    messageText(lastMessage, t, chat.type) ?? t(`type.${lastMessage.type}`);
  const hasFailed = lastMessage.fromMe && lastMessage.errorReason !== null;
  const status = hasFailed ? "FAILED" : lastMessage.status;

  return (
    <>
      {lastMessage.fromMe && status && (
        <MessageStatusIcon status={status} isGroup={chat.isGroup} />
      )}
      <Text
        flex="1"
        minW={0}
        fontSize="xs"
        color={
          hasFailed ? "status.error.fg" : isUnread ? "text.primary" : color
        }
        truncate
      >
        {author ? `${author}: ${text}` : text}
      </Text>
    </>
  );
}
