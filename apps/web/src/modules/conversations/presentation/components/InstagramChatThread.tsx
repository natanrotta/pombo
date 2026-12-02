import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Flex } from "@chakra-ui/react";
import type { InstagramDevice } from "@/modules/devices";
import {
  InteractionReplyModal,
  useHideInteraction,
  useInstagramInteractions,
  type InstagramInteraction,
  type ReplyKind,
} from "@/modules/instagram";
import { ChatGone } from "@/modules/conversations/presentation/components/ChatGone";
import { InstagramComposer } from "@/modules/conversations/presentation/components/InstagramComposer";
import { InstagramPostBubble } from "@/modules/conversations/presentation/components/InstagramPostBubble";
import { MessageList } from "@/modules/conversations/presentation/components/MessageList";
import { OfficialPendingReply } from "@/modules/conversations/presentation/components/OfficialPendingReply";
import { ThreadHeader } from "@/modules/conversations/presentation/components/ThreadHeader";
import {
  useChatMessages,
  useMarkChatRead,
} from "@/modules/conversations/presentation/hooks/useConversations";
import { useInstagramReplies } from "@/modules/conversations/presentation/hooks/useInstagramReplies";
import { useMessageErrorAction } from "@/modules/conversations/presentation/hooks/useMessageErrorAction";
import { useMessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";
import type { InstagramReplyContent } from "@/modules/conversations/presentation/utils/instagramReplyContent";
import type {
  Chat,
  ChatMessage,
} from "@/modules/conversations/domain/entities/Conversation";

const POST_TYPES = new Set<ChatMessage["type"]>([
  "comment",
  "mention",
  "share",
]);

interface ReplyTarget {
  interaction: InstagramInteraction;
  kind: ReplyKind;
}

interface InstagramChatThreadProps {
  device: InstagramDevice;
  chat: Chat;
  /** When `chat` was loaded; 0 when it is not in the list any more. */
  chatUpdatedAt: number;
  onBack: () => void;
}

const NO_TEMPLATES = () => undefined;

/** An open Instagram conversation, with its 24 h window. Opening it marks it
 *  as read, as the Instagram app does. */
export function InstagramChatThread({
  device,
  chat,
  chatUpdatedAt,
  onBack,
}: InstagramChatThreadProps) {
  const { replies, isPosting, send, retry, discard, forgetStored } =
    useInstagramReplies(chat);
  const thread = useChatMessages(device.id, chat.id, isPosting);
  const handleErrorAction = useMessageErrorAction(device.id, NO_TEMPLATES);
  const { mutate: markRead } = useMarkChatRead();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Once per opening (the thread is mounted with the chat as `key`), and only
  // when something is unread.
  const hasUnread = chat.unreadCount > 0;
  const markedRef = useRef(false);
  useEffect(() => {
    if (markedRef.current || !hasUnread) return;
    markedRef.current = true;
    markRead(chat);
  }, [hasUnread, markRead, chat]);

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

  // Comments, mentions and shares have their own bubble; a comment or a
  // mention also its interaction, read for the ones on screen.
  const interactionIds = useMemo(
    () =>
      thread.messages.flatMap((message) => {
        const id = message.content?.instagram?.post?.interactionId;
        return id && !message.fromMe && POST_TYPES.has(message.type)
          ? [id]
          : [];
      }),
    [thread.messages],
  );
  const interactions = useInstagramInteractions(device.id, interactionIds);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const hide = useHideInteraction();
  const handleReply = useCallback(
    (interaction: InstagramInteraction, kind: ReplyKind) =>
      setReplyTarget({ interaction, kind }),
    [],
  );
  const { mutate: hideInteraction } = hide;
  const handleToggleHidden = useCallback(
    (interaction: InstagramInteraction) =>
      hideInteraction({ interaction, hidden: !interaction.isHidden }),
    [hideInteraction],
  );
  const hidingId = hide.isPending ? hide.variables?.interaction.id : undefined;
  const renderMessage = useCallback(
    (message: ChatMessage) => {
      if (!POST_TYPES.has(message.type)) return null;
      const id = message.content?.instagram?.post?.interactionId;
      const interaction = id ? interactions.get(id) : undefined;
      return (
        <InstagramPostBubble
          deviceId={device.id}
          message={message}
          interaction={interaction}
          onReply={handleReply}
          onToggleHidden={handleToggleHidden}
          isHiding={interaction !== undefined && interaction.id === hidingId}
        />
      );
    },
    [device.id, interactions, handleReply, handleToggleHidden, hidingId],
  );

  const handleSend = useCallback(
    (content: InstagramReplyContent) => {
      send(content);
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
        replies={pendingReplies}
        renderReply={(reply) => (
          <OfficialPendingReply
            reply={reply}
            onRetry={retry}
            onDiscard={discard}
          />
        )}
        scrollRef={scrollRef}
        onErrorAction={handleErrorAction}
        renderMessage={renderMessage}
      />
      <InstagramComposer
        device={device}
        messagingWindow={messagingWindow}
        // Never wrote in a direct message: only comments and mentions.
        isPublicOnly={
          chat.lastInboundAt === null && messagingWindow.state !== "open"
        }
        onSend={handleSend}
      />
      {replyTarget && (
        <InteractionReplyModal
          key={`${replyTarget.interaction.id}-${replyTarget.kind}`}
          interaction={replyTarget.interaction}
          kind={replyTarget.kind}
          onClose={() => setReplyTarget(null)}
        />
      )}
    </Flex>
  );
}
