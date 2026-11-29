import { memo } from "react";
import { Box, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiUsers } from "@/shared/components/icons";
import { formatDateTimeShort } from "@/shared/utils/date";
import { chatTitle } from "@/modules/conversations/presentation/utils/chatTitle";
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
      display="block"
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
      <Flex align="center" gap={2}>
        {chat.isGroup && (
          <Icon color="text.muted" aria-label={t("group")}>
            <FiUsers />
          </Icon>
        )}
        <Text textStyle="label" color="text.primary" lineClamp={1}>
          {chatTitle(chat)}
        </Text>
      </Flex>
      <Text textStyle="caption" color="text.muted">
        {chat.lastMessageAt
          ? formatDateTimeShort(chat.lastMessageAt)
          : t("noMessages")}
      </Text>
    </chakra.button>
  );
});
