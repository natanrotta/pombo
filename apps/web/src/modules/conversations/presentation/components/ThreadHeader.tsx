import { Button, Flex, Icon, IconButton, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiArrowLeft, FiCheck } from "@/shared/components/icons";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatFullPhone } from "@/shared/utils/phone";
import { DeviceLabel } from "@/modules/conversations/presentation/components/DeviceLabel";
import { useMarkChatRead } from "@/modules/conversations/presentation/hooks/useConversations";
import { chatTitle } from "@/modules/conversations/presentation/utils/chatTitle";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

interface ThreadHeaderProps {
  chat: Chat;
  deviceName: string;
  /** Phones show one panel at a time. */
  onBack: () => void;
}

/** Who the conversation is with, from which device, and "mark as read". */
export function ThreadHeader({ chat, deviceName, onBack }: ThreadHeaderProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const { showSuccess } = useNotify();
  const markRead = useMarkChatRead();

  return (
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
          {chatTitle(chat, t)}
        </Text>
        <Flex align="center" columnGap={2} wrap="wrap" minW={0}>
          {chat.name && chat.phone && (
            <Text textStyle="numeric" fontSize="xs" color="text.muted">
              {formatFullPhone(chat.phone)}
            </Text>
          )}
          {chat.name && chat.username && (
            <Text fontSize="xs" color="text.muted" wordBreak="break-all">
              {`@${chat.username}`}
            </Text>
          )}
          <DeviceLabel name={deviceName} type={chat.type} />
        </Flex>
      </Flex>
      <Button
        variant="outline"
        size="xs"
        loading={markRead.isPending}
        onClick={() =>
          markRead.mutate(chat, {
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
  );
}
