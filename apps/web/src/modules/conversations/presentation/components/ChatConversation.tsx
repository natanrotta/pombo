import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Flex, Skeleton, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiInbox } from "@/shared/components/icons";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useNotify } from "@/shared/hooks/useNotify";
import { usePageVisible } from "@/shared/hooks/usePageVisible";
import type { Device } from "@/modules/devices";
import {
  useHideInteraction,
  type InstagramInteraction,
  type ReplyKind,
} from "@/modules/instagram";
import type { PreviewContent } from "@/modules/messaging";
import { ChatDetailsDrawer } from "@/modules/conversations/presentation/components/ChatDetailsDrawer";
import { ChatGone } from "@/modules/conversations/presentation/components/ChatGone";
import {
  ConversationComposer,
  type QuoteDraft,
  type ReplyTarget,
} from "@/modules/conversations/presentation/components/ConversationComposer";
import { ConversationHeader } from "@/modules/conversations/presentation/components/ConversationHeader";
import {
  MessageRow,
  type MessageActionHandlers,
  type RowHighlight,
} from "@/modules/conversations/presentation/components/MessageRow";
import {
  MessageTimeline,
  type MessageTimelineHandle,
} from "@/modules/conversations/presentation/components/MessageTimeline";
import {
  interactionIdOf,
  useChatInteractions,
} from "@/modules/conversations/presentation/hooks/useChatInteractions";
import { useChatMessages } from "@/modules/conversations/presentation/hooks/useChatMessages";
import { useChatSends } from "@/modules/conversations/presentation/hooks/useChatSends";
import {
  useAutoMarkRead,
  useDeleteChat,
} from "@/modules/conversations/presentation/hooks/useConversations";
import { useMessageDelete } from "@/modules/conversations/presentation/hooks/useMessageDelete";
import { useMessageReactions } from "@/modules/conversations/presentation/hooks/useMessageReactions";
import { useMessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";
import { chatTitle } from "@/modules/conversations/presentation/utils/chatTitle";
import { waitingTime } from "@/modules/conversations/presentation/utils/waitingTime";
import {
  messageActionsOf,
  writeStateOf,
  type ActionContext,
} from "@/modules/conversations/presentation/utils/messageActions";
import { messageText } from "@/modules/conversations/presentation/utils/messageText";
import {
  pendingMessage,
  type SendRequest,
} from "@/modules/conversations/presentation/utils/pendingSend";
import {
  buildTimeline,
  type TimelineEntry,
  type TimelineRow,
} from "@/modules/conversations/presentation/utils/timeline";
import type {
  Chat,
  ChatMessage,
  DeleteScope,
} from "@/modules/conversations/domain/entities/Conversation";

interface ChatConversationProps {
  /** The device of the chat. */
  device: Device;
  chat: Chat;
  /** When `chat` was loaded; 0 when it is not in the list any more. */
  chatUpdatedAt: number;
  /** The server's clock, to count the wait. */
  now: number;
  /** Phones show one panel at a time. */
  onBack: () => void;
}

/** How long a line reached from a quote stays tinted, from when it is drawn. */
const HIGHLIGHT_MS = 2_000;
/** A line asked for and never drawn (the list changed under it) gives up. */
const REACH_TIMEOUT_MS = 5_000;

/** A delete being asked: the message, for whom, and where the focus goes
 *  back to. */
interface DeleteAsk {
  message: ChatMessage;
  scope: DeleteScope;
}

/** The first page loading: a few bubbles on the wall. */
function TimelineSkeleton() {
  return (
    <Stack gap="2.5" px="6" py="6" flex="1" bg="chat.bg" aria-hidden>
      {["45%", "30%", "55%", "25%", "40%"].map((width, index) => (
        <Skeleton
          key={width}
          h="10"
          w={width}
          borderRadius="14px"
          alignSelf={index % 2 ? "flex-end" : "flex-start"}
        />
      ))}
    </Stack>
  );
}

/**
 * One open conversation, of any channel: its header, its messages and its
 * composer. Mount it with the chat as `key`: what is being sent, the draft
 * and the answer's target belong to that chat only.
 *
 * What is written shows at once and becomes the stored message in place.
 * While it is open and on screen, what comes in is marked as read.
 */
export function ChatConversation({
  device,
  chat,
  chatUpdatedAt,
  now,
  onBack,
}: ChatConversationProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const { showSuccess, showError } = useNotify();
  const thread = useChatMessages(device.id, chat.id);
  const sends = useChatSends(chat, thread.messages);
  const { send, retry, discard, keyOf, pending } = sends;
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const deleteChat = useDeleteChat();
  const chatDelete = useConfirm();
  // Out of the list at once, and the conversation closes: a failure says why
  // and puts it back (`useDeleteChat`).
  const confirmChatDelete = () =>
    chatDelete.confirm((chatId) => {
      setIsDetailsOpen(false);
      deleteChat
        .mutateAsync(chatId)
        .then(() => showSuccess(t("deleteChat.done")))
        .catch(() => undefined);
      onBack();
    });
  const [sentCount, setSentCount] = useState(0);
  const [today] = useState(() => new Date());

  // Read once its newest messages are on screen: not while they load, nor
  // when they could not be read, nor while the user reads older ones.
  const isPageVisible = usePageVisible();
  const [isAtBottom, setIsAtBottom] = useState(true);
  const isShown =
    thread.messages.length > 0 && !thread.isError && !thread.isGone;
  useAutoMarkRead(chat, isPageVisible && isShown && isAtBottom);

  // Not the later of the two: Meta can also say that the window is closed.
  const isThreadNewer =
    thread.updatedAt > 0 && thread.updatedAt >= chatUpdatedAt;
  const messagingWindow = useMessagingWindow(
    isThreadNewer ? thread.windowClosesAt : chat.windowClosesAt,
    thread.clockOffset,
  );
  // A QR code number has no window; an Instagram chat only of comments and
  // mentions has none either (the Direct never opened).
  const shownWindow =
    device.type === "WHATSAPP" ||
    (device.type === "INSTAGRAM" && messagingWindow.state === "never")
      ? null
      : messagingWindow;

  const interactions = useChatInteractions(chat, thread.messages);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  // The quoted message: an answer to a comment quotes nothing, and the other
  // way round.
  const [quotingId, setQuotingId] = useState<string | null>(null);
  const handleReply = useCallback(
    (interaction: InstagramInteraction, kind: ReplyKind) => {
      setQuotingId(null);
      setReplyTarget({ interactionId: interaction.id, kind });
    },
    [],
  );

  // What each message allows now (D4, D9 and each channel's rules).
  const canWrite = writeStateOf(device) !== "blocked";
  const isWindowOpen = messagingWindow.state === "open";
  const actionContext = useMemo<ActionContext>(
    () => ({
      channel: device.type,
      canWrite,
      isWindowOpen,
      clockOffset: thread.clockOffset,
    }),
    [device.type, canWrite, isWindowOpen, thread.clockOffset],
  );
  const reactions = useMessageReactions(device.id, thread.messages);
  const deletes = useMessageDelete(chat, thread.messages);
  const [deleteAsk, setDeleteAsk] = useState<DeleteAsk | null>(null);
  /** Where the focus goes back once the delete is answered: the button that
   *  asked, else its line (the bar is gone while the message is deleted). */
  const returnFocus = useRef<HTMLElement | null>(null);
  const returnLine = useRef<HTMLElement | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);

  // Only while the message can still be answered (not deleted, the window
  // open); once it cannot, the quote is gone for good, so a window that
  // opens again does not bring it back.
  const found = quotingId
    ? thread.messages.find(({ id }) => id === quotingId)
    : undefined;
  const quoted =
    found && messageActionsOf(found, actionContext)?.canReply
      ? found
      : undefined;
  useEffect(() => {
    if (quotingId !== null && !quoted) setQuotingId(null);
  }, [quotingId, quoted]);
  const quote = useMemo<QuoteDraft | null>(
    () =>
      quoted?.waMessageId
        ? {
            messageId: quoted.id,
            waMessageId: quoted.waMessageId,
            author: quoted.senderName ?? chatTitle(chat, t),
            text:
              messageText(quoted, t, device.type) ?? t(`type.${quoted.type}`),
            fromMe: quoted.fromMe,
          }
        : null,
    [quoted, chat, t, device.type],
  );
  const clearQuote = useCallback(() => setQuotingId(null), []);

  const { react, chosenOf } = reactions;
  const handleQuote = useCallback((message: ChatMessage) => {
    setReplyTarget(null);
    setQuotingId(message.id);
    setFocusRequest((count) => count + 1);
  }, []);
  const handleCopy = useCallback(
    (text: string) => {
      void navigator.clipboard
        .writeText(text)
        .then(() => showSuccess(t("actions.copied")))
        .catch(() => showError(null, t("actions.copyFailed")));
    },
    [showSuccess, showError, t],
  );
  const handleDelete = useCallback(
    (
      message: ChatMessage,
      scope: DeleteScope,
      returnFocusTo: HTMLElement | null,
    ) => {
      returnFocus.current = returnFocusTo;
      returnLine.current =
        returnFocusTo?.closest<HTMLElement>('[data-cy="chat-row"]') ?? null;
      setDeleteAsk({ message, scope });
    },
    [],
  );
  const { mutate: hideInteraction, ...hide } = useHideInteraction();
  const handleToggleHidden = useCallback(
    (interaction: InstagramInteraction) =>
      hideInteraction({ interaction, hidden: !interaction.isHidden }),
    [hideInteraction],
  );
  const hidingId = hide.isPending ? hide.variables?.interaction.id : undefined;
  const messageActions = useMemo<MessageActionHandlers>(
    () => ({
      context: actionContext,
      onReact: react,
      onQuote: handleQuote,
      onCopy: handleCopy,
      onDelete: handleDelete,
      onAnswer: handleReply,
      onToggleHidden: handleToggleHidden,
    }),
    [
      actionContext,
      react,
      handleQuote,
      handleCopy,
      handleDelete,
      handleReply,
      handleToggleHidden,
    ],
  );
  const { remove, isDeleting } = deletes;
  const confirmDelete = () => {
    if (deleteAsk) {
      if (quotingId === deleteAsk.message.id) setQuotingId(null);
      remove(deleteAsk.message, deleteAsk.scope);
    }
    setDeleteAsk(null);
  };
  // A quote goes to the line it answers, which is tinted for a moment once it
  // is drawn (the line says when: `onReached`). Every jump is a new one (`id`),
  // so the same quote taken again focuses its line again.
  const timeline = useRef<MessageTimelineHandle>(null);
  const jumps = useRef(0);
  const [highlight, setHighlight] = useState<
    (RowHighlight & { key: string }) | null
  >(null);
  useEffect(() => {
    if (highlight === null) return;
    const timer = setTimeout(
      () => setHighlight(null),
      highlight.isReached ? HIGHLIGHT_MS : REACH_TIMEOUT_MS,
    );
    return () => clearTimeout(timer);
  }, [highlight]);
  const handleOpenQuote = useCallback((key: string) => {
    if (timeline.current?.scrollToKey(key)) {
      jumps.current += 1;
      setHighlight({ key, id: jumps.current, isReached: false });
    }
  }, []);
  const handleReached = useCallback(
    (id: number) =>
      setHighlight((current) =>
        current?.id === id && !current.isReached
          ? { ...current, isReached: true }
          : current,
      ),
    [],
  );

  const { id: chatId, jid, isGroup } = chat;
  const entries = useMemo(() => {
    const rows: TimelineRow[] = [
      ...thread.messages.map((message) => ({
        key: keyOf(message),
        message,
        send: null,
      })),
      ...pending.map((one) => ({
        key: one.key,
        message: pendingMessage(one, { id: chatId, jid }),
        send: one,
      })),
    ];
    return buildTimeline(rows, isGroup);
  }, [thread.messages, pending, keyOf, chatId, jid, isGroup]);

  // Instagram says under our last message when the person saw it.
  const seen = useMemo(() => {
    if (device.type !== "INSTAGRAM") return null;
    const last = [...entries]
      .reverse()
      .find(({ message, send }) => message.fromMe && send === null);
    const readAt = last?.message.status === "READ" ? last.message.readAt : null;
    return last && readAt ? { key: last.key, readAt } : null;
  }, [device.type, entries]);
  const seenLabel = seen
    ? t("seen", { time: waitingTime(seen.readAt, now, t) })
    : undefined;
  const peerName = chatTitle(chat, t);

  const handleSend = useCallback(
    (
      request: SendRequest,
      preview: PreviewContent,
      localSrc: string | null,
    ) => {
      send(request, preview, localSrc);
      setSentCount((count) => count + 1);
    },
    [send],
  );

  const renderEntry = useCallback(
    (entry: TimelineEntry) => {
      const id = interactionIdOf(entry.message);
      const interaction = id ? interactions.byId.get(id) : undefined;
      return (
        <MessageRow
          entry={entry}
          deviceId={device.id}
          channel={device.type}
          now={today}
          onRetry={retry}
          onDiscard={discard}
          onOpenQuote={handleOpenQuote}
          highlight={entry.key === highlight?.key ? highlight : undefined}
          onReached={handleReached}
          messageActions={messageActions}
          chosenReaction={entry.send ? undefined : chosenOf(entry.message.id)}
          isDeleting={!entry.send && isDeleting(entry.message.id)}
          interaction={interaction}
          isHiding={interaction !== undefined && interaction.id === hidingId}
          peerName={peerName}
          footnote={entry.key === seen?.key ? seenLabel : undefined}
        />
      );
    },
    [
      interactions.byId,
      device.id,
      device.type,
      today,
      retry,
      discard,
      handleOpenQuote,
      handleReached,
      highlight,
      messageActions,
      chosenOf,
      isDeleting,
      hidingId,
      peerName,
      seen?.key,
      seenLabel,
    ],
  );

  if (thread.isGone) return <ChatGone onClose={onBack} />;

  const renderMessages = () => {
    if (thread.isLoading) return <TimelineSkeleton />;
    if (thread.isError && entries.length === 0) {
      return (
        <Flex flex="1" bg="chat.bg" align="center" justify="center">
          <EmptyState
            size="sm"
            icon={FiInbox}
            title={t("error.title")}
            description={t("error.description")}
            actionLabel={tc("actions.retry")}
            onAction={() => void thread.refetch()}
          />
        </Flex>
      );
    }
    if (entries.length === 0) {
      return (
        <Flex flex="1" bg="chat.bg" align="center" justify="center">
          <EmptyState
            size="sm"
            icon={FiInbox}
            title={t("emptyThread.title")}
            description={t("emptyThread.description")}
          />
        </Flex>
      );
    }
    return (
      <MessageTimeline
        ref={timeline}
        entries={entries}
        label={t("thread", { name: chatTitle(chat, t) })}
        hasOlder={thread.hasOlder}
        isLoadingOlder={thread.isLoadingOlder}
        isOlderError={thread.isOlderError}
        onLoadOlder={thread.loadOlder}
        renderEntry={renderEntry}
        sentCount={sentCount}
        onAtBottomChange={setIsAtBottom}
      />
    );
  };

  return (
    <Flex direction="column" h="full" minH={0} data-cy="chat-conversation">
      <ConversationHeader
        chat={chat}
        device={device}
        messagingWindow={shownWindow}
        isDetailsOpen={isDetailsOpen}
        onToggleDetails={() => setIsDetailsOpen((open) => !open)}
        onBack={onBack}
      />
      <Box display="flex" flexDirection="column" flex="1" minH={0}>
        {renderMessages()}
      </Box>
      <ConversationComposer
        chat={chat}
        device={device}
        messagingWindow={messagingWindow}
        interactions={interactions.ordered}
        replyTarget={replyTarget}
        onReplyTargetChange={setReplyTarget}
        quote={quote}
        onQuoteClear={clearQuote}
        focusRequest={focusRequest}
        onSend={handleSend}
      />
      <ConfirmDialog
        isOpen={deleteAsk !== null}
        onClose={() => setDeleteAsk(null)}
        onConfirm={confirmDelete}
        title={t("actions.delete.title")}
        description={
          deleteAsk?.scope === "everyone"
            ? t("actions.delete.everyone", { name: chatTitle(chat, t) })
            : t("actions.delete.me")
        }
        confirmLabel={t("actions.delete.confirm")}
        finalFocusEl={() => {
          const [button, line] = [returnFocus.current, returnLine.current];
          if (button?.isConnected) return button;
          if (line?.isConnected) return line;
          // Neither is drawn any more: the field takes it, never the page.
          setFocusRequest((count) => count + 1);
          return null;
        }}
      />
      <ChatDetailsDrawer
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        chat={chat}
        device={device}
        messagingWindow={shownWindow}
        now={now}
        onDeleteChat={() => chatDelete.requestConfirm(chat.id)}
      />
      <ConfirmDialog
        isOpen={chatDelete.isOpen}
        onClose={chatDelete.cancel}
        onConfirm={confirmChatDelete}
        title={t("deleteChat.title")}
        description={t("deleteChat.description")}
        confirmLabel={t("deleteChat.confirm")}
      />
    </Flex>
  );
}
