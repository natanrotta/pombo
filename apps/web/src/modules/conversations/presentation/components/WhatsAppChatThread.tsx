import { useCallback, useRef } from "react";
import { Flex } from "@chakra-ui/react";
import type { WhatsAppDevice } from "@/modules/devices";
import { ChatGone } from "@/modules/conversations/presentation/components/ChatGone";
import { MessageList } from "@/modules/conversations/presentation/components/MessageList";
import { PendingReply } from "@/modules/conversations/presentation/components/PendingReply";
import { ReplyComposer } from "@/modules/conversations/presentation/components/ReplyComposer";
import { ThreadHeader } from "@/modules/conversations/presentation/components/ThreadHeader";
import { useChatMessages } from "@/modules/conversations/presentation/hooks/useConversations";
import { useReplies } from "@/modules/conversations/presentation/hooks/useReplies";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

interface WhatsAppChatThreadProps {
  device: WhatsAppDevice;
  chat: Chat;
  onBack: () => void;
}

/** An open unofficial conversation. */
export function WhatsAppChatThread({
  device,
  chat,
  onBack,
}: WhatsAppChatThreadProps) {
  const thread = useChatMessages(device.id, chat.id);
  const { replies, send, retry, settle } = useReplies(chat);
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleSend = useCallback(
    (text: string) => {
      send(text);
      // The scroll is reversed: 0 is the newest message.
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    },
    [send],
  );

  if (thread.isGone) return <ChatGone onClose={onBack} />;

  return (
    <Flex direction="column" h="full" minH={0} data-cy="chat-thread">
      <ThreadHeader chat={chat} deviceName={device.name} onBack={onBack} />
      <MessageList
        chat={chat}
        thread={thread}
        replies={replies}
        renderReply={(reply) => (
          <PendingReply
            reply={reply}
            isGroup={chat.isGroup}
            onSent={settle}
            onRetry={retry}
          />
        )}
        scrollRef={scrollRef}
      />
      <ReplyComposer deviceStatus={device.status} onSend={handleSend} />
    </Flex>
  );
}
