import { memo, useEffect, useMemo, useRef } from "react";
import { Box, Button, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { DeviceType, MessageStatus } from "@pingo/shared-types";
import { FiSmartphone } from "@/shared/components/icons";
import { ChatBubble } from "@/shared/components/chat/ChatBubble";
import { ChatDaySeparator } from "@/shared/components/chat/ChatDaySeparator";
import type { BubbleMessage } from "@/shared/components/chat/bubbleKind";
import { messageErrorText } from "@/modules/official";
import type { SentMessage } from "@/modules/messaging/domain/entities/Message";
import type { SandboxItem } from "@/modules/messaging/presentation/hooks/useSandbox";
import { useSentMessages } from "@/modules/messaging/presentation/hooks/useChannelSend";

/** Still waiting for its turn, or being typed. */
const QUEUED: ReadonlySet<MessageStatus> = new Set<MessageStatus>([
  "PENDING",
  "SENDING",
]);
/** The phone has it. */
const DELIVERED: ReadonlySet<MessageStatus> = new Set<MessageStatus>([
  "DELIVERY_ACK",
  "READ",
  "PLAYED",
]);

interface SandboxPreviewProps {
  deviceId: string;
  channel: DeviceType;
  /** Who it goes to, as the form says it. */
  recipient: string;
  items: SandboxItem[];
  /** A rate limit is counting down: nothing is asked meanwhile. */
  isPaused: boolean;
  onClear: () => void;
}

/**
 * What reaches the phone (`.sbwall`): each send as the chat will show it, its
 * ticks following the queue — clock while queued, one tick once WhatsApp has
 * it, two when delivered, colored when read — and why it failed.
 */
export const SandboxPreview = memo(function SandboxPreview({
  deviceId,
  channel,
  recipient,
  items,
  isPaused,
  onClear,
}: SandboxPreviewProps) {
  const { t } = useTranslation("sandbox");
  // A send with no answer has nothing to follow yet.
  const followed = useMemo(
    () => items.filter(({ isUnanswered }) => !isUnanswered),
    [items],
  );
  const sent = useSentMessages(deviceId, followed, isPaused);
  const statusOf = (item: SandboxItem): MessageStatus =>
    (!item.isUnanswered && sent.get(item.messageId)?.status) || item.status;

  const statuses = items.map(statusOf);
  const queued = statuses.filter((status) => QUEUED.has(status)).length;
  const delivered = statuses.filter((status) => DELIVERED.has(status)).length;
  // The connector types it like a person before it goes.
  const isTyping = statuses.includes("SENDING");

  // The newest send in view, as a chat does.
  const wallRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const wall = wallRef.current;
    if (wall) wall.scrollTop = wall.scrollHeight;
  }, [items.length]);

  return (
    <Flex
      direction="column"
      minH={{ base: "420px", lg: "0" }}
      bg="chat.bg"
      aria-label={t("preview.label")}
      role="region"
    >
      <Flex
        align="center"
        gap="2.5"
        h="48px"
        flex="none"
        px="4.5"
        borderBottomWidth="1px"
        borderColor="border.subtle"
      >
        <Flex
          align="center"
          justify="center"
          boxSize="26px"
          borderRadius="full"
          bg="bg.surface"
          borderWidth="1px"
          borderColor="border.default"
          color="text.muted"
          flexShrink={0}
          aria-hidden
        >
          <Icon boxSize="3.5">
            <FiSmartphone />
          </Icon>
        </Flex>
        <Flex direction="column" lineHeight="1.25" minW={0}>
          <Text textStyle="mono" fontSize="sm" fontWeight="500" truncate>
            {recipient || t("preview.to")}
          </Text>
          <Text
            as="span"
            aria-live="polite"
            fontSize="xs"
            color="text.muted"
            display="flex"
            alignItems="center"
            gap="5px"
          >
            {isTyping ? (
              <>
                <TypingDots />
                {t("preview.typing")}
              </>
            ) : (
              t("preview.idle")
            )}
          </Text>
        </Flex>
        <Box flex="1" />
        {items.length > 0 && (
          <>
            <Text
              fontSize="xs"
              color="text.muted"
              fontVariantNumeric="tabular-nums"
              whiteSpace="nowrap"
            >
              {t("preview.stats", { queued, delivered })}
            </Text>
            <Button variant="ghost" size="xs" onClick={onClear}>
              {t("actions.clear")}
            </Button>
          </>
        )}
      </Flex>
      <Flex
        ref={wallRef}
        direction="column"
        gap="3px"
        flex="1"
        minH="0"
        overflowY="auto"
        pt="2"
        pb="6"
        px={{ base: "4", md: "6" }}
        role="log"
        aria-label={t("preview.label")}
      >
        <ChatDaySeparator label={t("preview.today")} />
        {items.length === 0 ? (
          <Text alignSelf="center" mt="60px" fontSize="sm" color="chat.meta">
            {t("preview.empty")}
          </Text>
        ) : (
          items.map((item, index) => (
            <PreviewBubble
              key={item.key}
              item={item}
              sent={sent.get(item.messageId)}
              status={statuses[index]}
              channel={channel}
              isFirst={index === 0}
            />
          ))
        )}
      </Flex>
    </Flex>
  );
});

interface PreviewBubbleProps {
  item: SandboxItem;
  sent: SentMessage | undefined;
  status: MessageStatus;
  channel: DeviceType;
  isFirst: boolean;
}

/** One send, as a message of the chat. */
const PreviewBubble = memo(function PreviewBubble({
  item,
  sent,
  status,
  channel,
  isFirst,
}: PreviewBubbleProps) {
  const { t } = useTranslation("sandbox");
  const { t: tOfficial } = useTranslation("official");
  const error = sent?.error ?? item.error ?? null;
  const message: BubbleMessage = {
    type: item.preview.type,
    content: item.preview.content,
    fromMe: true,
    status,
    sentAt: item.sentAt,
    editedAt: null,
    deletedAt: null,
    deletedScope: null,
    reactions: [],
    error,
    senderName: null,
  };
  const reason = sent?.failureReason;
  const errorText = error
    ? messageErrorText(error, tOfficial)
    : reason
      ? t(`failure.${reason}`, { defaultValue: reason })
      : undefined;

  return (
    <>
      <ChatBubble
        message={message}
        channel={channel}
        isFirst={isFirst}
        mediaSrc={item.mediaSrc}
        errorText={status === "FAILED" ? errorText : undefined}
      />
      {item.isUnanswered && (
        <Text alignSelf="flex-end" fontSize="xs" color="chat.meta">
          {t("preview.unanswered")}
        </Text>
      )}
    </>
  );
});

/** Three dots that pulse while a message is typed (`.typing`). Still when the
 *  person asked for less motion. */
function TypingDots() {
  return (
    <chakra.span
      display="inline-flex"
      gap="3px"
      alignItems="center"
      aria-hidden
    >
      {[0, 0.15, 0.3].map((delay) => (
        <chakra.span
          key={delay}
          boxSize="4px"
          borderRadius="full"
          bg="chat.meta"
          animation="pingo-typing 1.2s infinite"
          style={{ animationDelay: `${delay}s` }}
          _motionReduce={{ animation: "none" }}
        />
      ))}
    </chakra.span>
  );
}
