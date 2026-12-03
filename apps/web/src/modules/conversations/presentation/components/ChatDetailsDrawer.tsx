import type { ComponentType } from "react";
import { chakra, Flex, Icon, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  FiChevronRight,
  FiCopy,
  FiFlask,
  FiSmartphone,
  FiTrash2,
} from "@/shared/components/icons";
import { AppDrawer } from "@/shared/components/ui/AppDrawer";
import { ChatAvatar } from "@/shared/components/ui/ChatAvatar";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatFullPhone } from "@/shared/utils/phone";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import type { Device } from "@/modules/devices";
import type { MessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";
import { chatTitle } from "@/modules/conversations/presentation/utils/chatTitle";
import { waitingTime } from "@/modules/conversations/presentation/utils/waitingTime";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

const devicePath = (id: string) =>
  ROUTE_PATHS.deviceDetail.replace(":id", encodeURIComponent(id));

/** How the person is reached: the number, or the Instagram `@`. */
function contactOf(chat: Chat): string | null {
  if (chat.username) return `@${chat.username}`;
  if (chat.phone) return formatFullPhone(chat.phone);
  return null;
}

interface DetailsActionProps {
  icon: ComponentType;
  label: string;
  onClick: () => void;
  isLink?: boolean;
  /** An action that destroys something, in the error color. */
  isDanger?: boolean;
  dataCy: string;
}

/** A line of the drawer's actions (`.pi`). */
function DetailsAction({
  icon: Glyph,
  label,
  onClick,
  isLink = false,
  isDanger = false,
  dataCy,
}: DetailsActionProps) {
  return (
    <chakra.button
      type="button"
      onClick={onClick}
      data-cy={dataCy}
      display="flex"
      alignItems="center"
      gap="9px"
      w="full"
      h="8"
      px="9px"
      borderRadius="7px"
      fontSize="sm"
      color={isDanger ? "status.error.fg" : "text.primary"}
      transition="background 0.1s"
      _hover={{ bg: "bg.hover" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "-2px",
      }}
    >
      <Icon
        boxSize="15px"
        color={isDanger ? "status.error.fg" : "text.muted"}
        aria-hidden
      >
        <Glyph />
      </Icon>
      <chakra.span flex="1" textAlign="start">
        {label}
      </chakra.span>
      {isLink ? (
        <Icon boxSize="3.5" color="text.muted" aria-hidden>
          <FiChevronRight />
        </Icon>
      ) : null}
    </chakra.button>
  );
}

interface ChatDetailsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  chat: Chat;
  device: Pick<Device, "id" | "name" | "type">;
  /** `null` when the channel has none. */
  messagingWindow: MessagingWindow | null;
  /** The server's clock, to count the wait. */
  now: number;
  /** "Apagar conversa": asks first (the caller confirms). */
  onDeleteChat?: () => void;
}

/**
 * The details of a conversation (`.idrawer`): who it is with, the channel, the
 * device, the window and the wait, and where to go from here. The Sandbox
 * opens with no recipient filled in: a number never goes in a URL.
 */
export function ChatDetailsDrawer({
  isOpen,
  onClose,
  chat,
  device,
  messagingWindow,
  now,
  onDeleteChat,
}: ChatDetailsDrawerProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const { showSuccess } = useNotify();
  const contact = contactOf(chat);
  const channel = tc(`deviceType.${chat.type}`);

  const windowValue = !messagingWindow
    ? t("details.notApplicable")
    : messagingWindow.state === "open"
      ? t("details.windowLeft", {
          hours: Math.floor(messagingWindow.minutesLeft / 60),
          minutes: String(messagingWindow.minutesLeft % 60).padStart(2, "0"),
        })
      : t("window.closed");

  const facts = [
    {
      label: t("details.channel"),
      value: chat.isGroup ? t("details.channelGroup", { channel }) : channel,
    },
    { label: t("details.device"), value: device.name },
    { label: t("details.window"), value: windowValue },
    {
      label: t("details.waiting"),
      value: chat.waitingSince
        ? t("details.waitingFor", {
            time: waitingTime(chat.waitingSince, now, t),
          })
        : t("details.notWaiting"),
    },
  ];

  const handleCopy = async () => {
    if (!contact) return;
    try {
      await navigator.clipboard.writeText(contact);
      showSuccess(t("details.copied"));
    } catch {
      // Clipboard unavailable (an insecure origin): nothing to surface, as
      // `CopyButton` does.
    }
  };

  return (
    <AppDrawer isOpen={isOpen} onClose={onClose} title={t("details.title")}>
      <Stack gap={0} data-cy="chat-details">
        <Flex
          direction="column"
          align="center"
          gap="1"
          textAlign="center"
          pt="2"
          pb="18px"
          borderBottomWidth="1px"
          borderColor="border.subtle"
        >
          <chakra.span mb="2">
            <ChatAvatar
              size="lg"
              name={chat.isGroup ? null : chat.name}
              src={chat.avatarUrl}
              isGroup={chat.isGroup}
              channel={chat.type}
              channelLabel={channel}
            />
          </chakra.span>
          <chakra.span fontSize="lg" fontWeight="600" color="text.primary">
            {chatTitle(chat, t)}
          </chakra.span>
          {contact ? (
            <chakra.span textStyle="mono" fontSize="xs" color="text.muted">
              {contact}
            </chakra.span>
          ) : null}
        </Flex>
        <chakra.dl py="2">
          {facts.map(({ label, value }) => (
            <Flex
              key={label}
              justify="space-between"
              gap="2.5"
              py="9px"
              fontSize="sm"
              borderBottomWidth="1px"
              borderBottomStyle="dashed"
              borderColor="border.subtle"
            >
              <chakra.dt color="text.muted">{label}</chakra.dt>
              <chakra.dd
                textAlign="end"
                fontWeight="500"
                color="text.primary"
                minW={0}
                wordBreak="break-word"
              >
                {value}
              </chakra.dd>
            </Flex>
          ))}
        </chakra.dl>
        <Stack gap="0.5" mx="-9px" py="2.5">
          <DetailsAction
            icon={FiSmartphone}
            label={t("details.openDevice")}
            dataCy="chat-details-device"
            isLink
            onClick={() => navigate(devicePath(device.id))}
          />
          <DetailsAction
            icon={FiFlask}
            label={t("details.sandbox")}
            dataCy="chat-details-sandbox"
            isLink
            onClick={() => navigate(`${devicePath(device.id)}?tab=sandbox`)}
          />
          {contact ? (
            <DetailsAction
              icon={FiCopy}
              label={t("details.copy")}
              dataCy="chat-details-copy"
              onClick={() => void handleCopy()}
            />
          ) : null}
          {onDeleteChat ? (
            <DetailsAction
              icon={FiTrash2}
              label={t("deleteChat.action")}
              dataCy="chat-details-delete"
              isDanger
              onClick={onDeleteChat}
            />
          ) : null}
        </Stack>
      </Stack>
    </AppDrawer>
  );
}
