import { memo } from "react";
import { Box, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Avatar } from "@/components/ui/avatar";
import { FiUser, FiUsers } from "@/shared/components/icons";
import { MessageStatusIcon } from "@/modules/messaging";
import { listDate } from "@/modules/conversations/presentation/utils/chatDates";
import { chatTitle } from "@/modules/conversations/presentation/utils/chatTitle";
import { messageText } from "@/modules/conversations/presentation/utils/messageText";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

interface ChatListProps {
  chats: Chat[];
  selectedJid: string | null;
  onSelect: (chat: Chat) => void;
}

export function ChatList({ chats, selectedJid, onSelect }: ChatListProps) {
  return (
    <Box as="ul" listStyleType="none" data-cy="chat-list">
      {chats.map((chat) => (
        <Box as="li" key={chat.jid}>
          <ChatListItem
            chat={chat}
            isSelected={chat.jid === selectedJid}
            onSelect={onSelect}
          />
        </Box>
      ))}
    </Box>
  );
}

/** One line: how far it got, who wrote it (in a group) and what it says. */
function LastMessage({ chat }: { chat: Chat }) {
  const { t } = useTranslation("conversations");
  const { lastMessage } = chat;
  if (!lastMessage) return t("noMessages");

  const author = !chat.isGroup
    ? null
    : lastMessage.fromMe
      ? t("you")
      : lastMessage.senderName;
  const text = messageText(lastMessage, t) ?? t(`type.${lastMessage.type}`);

  return (
    <>
      {lastMessage.status && (
        <MessageStatusIcon status={lastMessage.status} isGroup={chat.isGroup} />
      )}
      <Text as="span" lineClamp={1} wordBreak="break-all">
        {author ? `${author}: ${text}` : text}
      </Text>
    </>
  );
}

interface ChatListItemProps {
  chat: Chat;
  isSelected: boolean;
  onSelect: (chat: Chat) => void;
}

const ChatListItem = memo(function ChatListItem({
  chat,
  isSelected,
  onSelect,
}: ChatListItemProps) {
  const { t } = useTranslation("conversations");

  return (
    <chakra.button
      type="button"
      onClick={() => onSelect(chat)}
      aria-current={isSelected ? "true" : undefined}
      display="flex"
      alignItems="center"
      gap={3}
      w="full"
      textAlign="left"
      px={4}
      py={3}
      borderBottomWidth="1px"
      borderColor="border.subtle"
      bg={isSelected ? "bg.active" : "transparent"}
      cursor="pointer"
      transition="background-color 150ms ease"
      _hover={{ bg: isSelected ? "bg.active" : "bg.hover" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "-2px",
      }}
    >
      {/* Initials only: a photo would be one more request to WhatsApp for each
          conversation. The name is right next to it. */}
      <Avatar
        aria-hidden="true"
        size="md"
        flexShrink={0}
        // The selected line has the avatar's own color.
        bg={isSelected ? "bg.surface" : undefined}
        name={chat.isGroup ? undefined : (chat.name ?? undefined)}
        icon={
          chat.isGroup || !chat.name ? (
            <Icon>{chat.isGroup ? <FiUsers /> : <FiUser />}</Icon>
          ) : undefined
        }
      />
      <Box flex="1" minW={0}>
        <Flex align="baseline" justify="space-between" gap={2}>
          <Text textStyle="label" color="text.primary" lineClamp={1}>
            {chat.isGroup && (
              <chakra.span srOnly>{`${t("group")}: `}</chakra.span>
            )}
            {chatTitle(chat)}
          </Text>
          {chat.lastMessageAt && (
            <Text
              textStyle="numeric"
              fontSize="2xs"
              color="text.muted"
              flexShrink={0}
            >
              {listDate(chat.lastMessageAt, t, new Date())}
            </Text>
          )}
        </Flex>
        <Flex
          align="center"
          gap={1}
          mt={0.5}
          textStyle="caption"
          color="text.muted"
          minW={0}
        >
          <LastMessage chat={chat} />
        </Flex>
      </Box>
    </chakra.button>
  );
});
