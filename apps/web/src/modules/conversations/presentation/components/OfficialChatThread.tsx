import { useCallback, useEffect, useMemo, useRef } from "react";
import { Flex, useDisclosure } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { OfficialDevice } from "@/modules/devices";
import { TemplatePicker, type FilledTemplate } from "@/modules/templates";
import { ChatGone } from "@/modules/conversations/presentation/components/ChatGone";
import { MessageList } from "@/modules/conversations/presentation/components/MessageList";
import { OfficialComposer } from "@/modules/conversations/presentation/components/OfficialComposer";
import { OfficialPendingReply } from "@/modules/conversations/presentation/components/OfficialPendingReply";
import { ThreadHeader } from "@/modules/conversations/presentation/components/ThreadHeader";
import { useChatMessages } from "@/modules/conversations/presentation/hooks/useConversations";
import { useMessageErrorAction } from "@/modules/conversations/presentation/hooks/useMessageErrorAction";
import { useMessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";
import { useOfficialReplies } from "@/modules/conversations/presentation/hooks/useOfficialReplies";
import type { ReplyContent } from "@/modules/conversations/presentation/utils/replyContent";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

interface OfficialChatThreadProps {
  device: OfficialDevice;
  chat: Chat;
  /** When `chat` was loaded; 0 when it is not in the list any more. */
  chatUpdatedAt: number;
  onBack: () => void;
}

/** An open official conversation, with its 24 h window. */
export function OfficialChatThread({
  device,
  chat,
  chatUpdatedAt,
  onBack,
}: OfficialChatThreadProps) {
  const { t } = useTranslation("conversations");
  const { replies, isPosting, send, retry, discard, forgetStored } =
    useOfficialReplies(chat);
  const thread = useChatMessages(device.id, chat.id, isPosting);
  const picker = useDisclosure();
  const handleErrorAction = useMessageErrorAction(device.id, picker.onOpen);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Not the later of the two: Meta can also say that the window is closed.
  const isThreadNewer =
    thread.updatedAt > 0 && thread.updatedAt >= chatUpdatedAt;
  const messagingWindow = useMessagingWindow(
    isThreadNewer ? thread.windowClosesAt : chat.windowClosesAt,
    thread.clockOffset,
  );

  const storedIds = useMemo(
    () => new Set(thread.messages.map(({ id }) => id)),
    [thread.messages],
  );
  useEffect(() => forgetStored(storedIds), [forgetStored, storedIds]);
  const pendingReplies = replies.filter(
    ({ messageId }) => messageId === null || !storedIds.has(messageId),
  );

  const handleSend = useCallback(
    (content: ReplyContent) => {
      send(content);
      // The scroll is reversed: 0 is the newest message.
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    },
    [send],
  );
  const handleSendTemplate = useCallback(
    (filled: FilledTemplate) => handleSend({ type: "template", filled }),
    [handleSend],
  );

  if (thread.isGone) return <ChatGone onClose={onBack} />;

  return (
    <Flex direction="column" h="full" minH={0} data-cy="chat-thread">
      <ThreadHeader chat={chat} deviceName={device.name} onBack={onBack} />
      <MessageList
        chat={chat}
        thread={thread}
        replies={pendingReplies}
        renderReply={(reply) => (
          <OfficialPendingReply
            reply={reply}
            onRetry={retry}
            onDiscard={discard}
            onChooseTemplate={picker.onOpen}
          />
        )}
        scrollRef={scrollRef}
        onErrorAction={handleErrorAction}
      />
      <OfficialComposer
        device={device}
        messagingWindow={messagingWindow}
        onSend={handleSend}
        onChooseTemplate={picker.onOpen}
      />
      <TemplatePicker
        deviceId={device.id}
        isOpen={picker.open}
        onClose={picker.onClose}
        submitLabel={t("reply.sendTemplate")}
        onSubmit={handleSendTemplate}
      />
    </Flex>
  );
}
