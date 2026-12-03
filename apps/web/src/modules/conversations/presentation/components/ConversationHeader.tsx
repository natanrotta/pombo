import { chakra, Flex, Icon, IconButton } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiArrowLeft, FiSidebar } from "@/shared/components/icons";
import { ChatAvatar } from "@/shared/components/ui/ChatAvatar";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import type { Device } from "@/modules/devices";
import { WindowIndicator } from "@/modules/conversations/presentation/components/WindowIndicator";
import type { MessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";
import { chatTitle } from "@/modules/conversations/presentation/utils/chatTitle";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

interface ConversationHeaderProps {
  chat: Chat;
  device: Pick<Device, "name" | "type">;
  /** `null`: the chat has no window to show (a QR code number, or an
   *  Instagram chat with only comments and mentions). */
  messagingWindow: MessagingWindow | null;
  isDetailsOpen: boolean;
  onToggleDetails: () => void;
  /** Phones show one panel at a time. */
  onBack: () => void;
}

/**
 * The top of a conversation (`.hdr`): who it is with, from which device, the
 * 24 h window when the channel has one, and the details. The name opens the
 * details too.
 */
export function ConversationHeader({
  chat,
  device,
  messagingWindow,
  isDetailsOpen,
  onToggleDetails,
  onBack,
}: ConversationHeaderProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const title = chatTitle(chat, t);
  const channel = tc(`deviceType.${chat.type}`);

  return (
    <Flex
      as="header"
      align="center"
      gap="11px"
      h="76px"
      flexShrink={0}
      ps={{ base: 3, md: 6 }}
      pe={{ base: 3, md: 6 }}
      pt="1"
      borderBottomWidth="1px"
      borderColor="border.subtle"
      bg="bg.panel"
    >
      <IconButton
        display={{ base: "inline-flex", lg: "none" }}
        variant={"quiet" as "ghost"}
        size="sm"
        aria-label={tc("actions.back")}
        onClick={onBack}
      >
        <Icon>
          <FiArrowLeft />
        </Icon>
      </IconButton>
      <ChatAvatar
        size="sm"
        name={chat.isGroup ? null : chat.name}
        src={chat.avatarUrl}
        isGroup={chat.isGroup}
      />
      {/* The heading holds the button: a button may not hold a heading. */}
      <chakra.h2 display="flex" minW={0}>
        <chakra.button
          type="button"
          onClick={onToggleDetails}
          aria-haspopup="dialog"
          data-cy="chat-details-open"
          display="flex"
          flexDirection="column"
          alignItems="flex-start"
          minW={0}
          lineHeight="1.25"
          textAlign="start"
          borderRadius="sm"
          _focusVisible={{
            outline: "2px solid",
            outlineColor: "border.focus",
            outlineOffset: "2px",
          }}
        >
          <chakra.span
            fontSize="md"
            fontWeight="600"
            color="text.primary"
            truncate
            maxW="full"
          >
            {title}
          </chakra.span>
          <chakra.span
            display="flex"
            alignItems="center"
            gap="5px"
            fontSize="xs"
            color="text.muted"
            minW={0}
            maxW="full"
          >
            <DeviceTypeIcon type={device.type} boxSize={3} />
            <chakra.span srOnly>{`${channel}, ${t("device")}: `}</chakra.span>
            <chakra.span truncate>{device.name}</chakra.span>
          </chakra.span>
        </chakra.button>
      </chakra.h2>
      <chakra.span flex="1" />
      {messagingWindow ? <WindowIndicator window={messagingWindow} /> : null}
      <IconButton
        variant={"quiet" as "ghost"}
        size="sm"
        aria-label={t("details.title")}
        aria-pressed={isDetailsOpen}
        data-cy="chat-details-toggle"
        onClick={onToggleDetails}
      >
        <Icon boxSize="17px">
          <FiSidebar />
        </Icon>
      </IconButton>
    </Flex>
  );
}
