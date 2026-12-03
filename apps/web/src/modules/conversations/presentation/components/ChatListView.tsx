import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
} from "react";
import { Box, Button, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Virtuoso, type ListRange, type VirtuosoHandle } from "react-virtuoso";
import { ChatListSkeleton } from "@/shared/components/skeletons/ChatListSkeleton";
import { ChatListRow } from "@/modules/conversations/presentation/components/ChatListRow";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

/** A guess for the lines not measured yet; each one is measured once drawn. */
const ESTIMATED_ROW_PX = 62;
/** How far past the screen lines are drawn, so a fast scroll finds them. */
const OVERSCAN = { top: 240, bottom: 480 };
/** The lines a Page Up or Page Down moves. */
const PAGE_STEP = 10;
/** A pointer or a cursor that rests this long on a line warms its chat. */
const INTENT_MS = 150;

const optionId = (chatId: string) => `inbox-chat-${chatId}`;

/** The scroller is not a stop of its own: the list itself takes the focus. */
const Scroller = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { context?: unknown }
>(function Scroller({ context: _context, ...props }, ref) {
  return <div {...props} ref={ref} tabIndex={-1} />;
});

const Header = () => <Box h="1.5" />;

interface FooterContext {
  isFetchingNextPage: boolean;
}

/** Under the last line: the next page loading, or some air. Hidden from the
 *  listbox, which holds only options. */
function Footer({ context }: { context?: FooterContext }) {
  return context?.isFetchingNextPage ? (
    <Box aria-hidden>
      <ChatListSkeleton rows={2} />
    </Box>
  ) : (
    <Box h="2.5" />
  );
}

const NOTHING_DRAWN: ListRange = { startIndex: 0, endIndex: -1 };

interface ChatListViewProps {
  chats: readonly Chat[];
  /** By device id. */
  deviceNames: ReadonlyMap<string, string>;
  selectedId: string | null;
  /** The server's clock, to count the waits. */
  now: number;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  /** The last next page failed. */
  hasLoadMoreFailed: boolean;
  onLoadMore: () => void;
  onOpen: (chat: Chat) => void;
  /** Warms what a line opens. */
  onPrefetch: (chat: Chat) => void;
}

/**
 * The conversations, virtualized: only the lines near the screen are in the
 * page, however many are loaded, each measured as drawn. The next page loads
 * as the end comes near. It is one listbox: arrows, Page Up and Down, Home and
 * End move through it, Enter or Space opens.
 */
export function ChatListView({
  chats,
  deviceNames,
  selectedId,
  now,
  hasNextPage,
  isFetchingNextPage,
  hasLoadMoreFailed,
  onLoadMore,
  onOpen,
  onPrefetch,
}: ChatListViewProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const virtuoso = useRef<VirtuosoHandle>(null);
  // The lines in the page: the keyboard's line is named to a screen reader
  // only while it is one of them (an id must point at an element).
  const [drawn, setDrawn] = useState<ListRange>(NOTHING_DRAWN);
  // By id, not by index: a live update moves the lines.
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIndex = activeId
    ? chats.findIndex((chat) => chat.id === activeId)
    : -1;

  const intent = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(intent.current), []);
  const prefetchSoon = useCallback(
    (chat: Chat) => {
      clearTimeout(intent.current);
      intent.current = setTimeout(() => onPrefetch(chat), INTENT_MS);
    },
    [onPrefetch],
  );

  const moveTo = (index: number) => {
    const chat = chats[index];
    if (!chat) return;
    setActiveId(chat.id);
    virtuoso.current?.scrollIntoView({ index, behavior: "auto" });
    prefetchSoon(chat);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (chats.length === 0) return;
    const from =
      activeIndex >= 0
        ? activeIndex
        : chats.findIndex((chat) => chat.id === selectedId);
    const last = chats.length - 1;
    const target: Record<string, number> = {
      ArrowDown: Math.min(last, from + 1),
      ArrowUp: Math.max(0, from - 1),
      PageDown: Math.min(last, Math.max(0, from) + PAGE_STEP),
      PageUp: Math.max(0, from - PAGE_STEP),
      Home: 0,
      End: last,
    };
    if (event.key in target) {
      event.preventDefault();
      moveTo(target[event.key]);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && activeIndex >= 0) {
      event.preventDefault();
      onOpen(chats[activeIndex]);
    }
  };

  const handleFocus = () => {
    if (activeIndex >= 0) return;
    const selected = chats.findIndex((chat) => chat.id === selectedId);
    const start = selected >= 0 ? selected : 0;
    if (chats[start]) setActiveId(chats[start].id);
  };

  const handleOpen = useCallback(
    (chat: Chat) => {
      setActiveId(chat.id);
      onOpen(chat);
    },
    [onOpen],
  );

  const isActiveDrawn =
    activeIndex >= drawn.startIndex && activeIndex <= drawn.endIndex;
  // The size of the set is not known while more pages exist.
  const setSize = hasNextPage ? -1 : chats.length;

  return (
    <Flex direction="column" flex="1" minH={0}>
      <Box
        role="listbox"
        tabIndex={0}
        aria-label={t("list")}
        aria-activedescendant={
          activeIndex >= 0 && isActiveDrawn
            ? optionId(chats[activeIndex].id)
            : undefined
        }
        aria-busy={isFetchingNextPage}
        data-cy="chat-list"
        onKeyDown={handleKeyDown}
        onFocus={handleFocus}
        flex="1"
        minH={0}
        outline="none"
        css={{
          "&:focus-visible [data-active]": {
            outline: "2px solid",
            outlineColor: "border.focus",
            outlineOffset: "-2px",
          },
        }}
      >
        <Virtuoso<Chat, FooterContext>
          ref={virtuoso}
          style={{ height: "100%" }}
          data={chats}
          computeItemKey={(_, chat) => chat.id}
          defaultItemHeight={ESTIMATED_ROW_PX}
          increaseViewportBy={OVERSCAN}
          endReached={() => {
            if (hasNextPage && !isFetchingNextPage && !hasLoadMoreFailed) {
              onLoadMore();
            }
          }}
          context={{ isFetchingNextPage }}
          rangeChanged={setDrawn}
          components={{ Scroller, Header, Footer }}
          itemContent={(index, chat) => (
            <Box px="1.5">
              <ChatListRow
                chat={chat}
                optionId={optionId(chat.id)}
                position={index + 1}
                setSize={setSize}
                deviceName={deviceNames.get(chat.deviceId)}
                isSelected={chat.id === selectedId}
                isActive={index === activeIndex}
                now={now}
                onOpen={handleOpen}
                onHover={prefetchSoon}
              />
            </Box>
          )}
        />
      </Box>
      {hasNextPage && hasLoadMoreFailed ? (
        // Out of the listbox: a listbox holds only options.
        <Flex justify="center" py={3}>
          <Button size="xs" variant="outline" onClick={onLoadMore}>
            {tc("actions.retry")}
          </Button>
        </Flex>
      ) : null}
    </Flex>
  );
}
