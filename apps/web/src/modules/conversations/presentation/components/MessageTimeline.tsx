import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { Box, Button, chakra, Flex, Icon, Skeleton } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { FiArrowDown } from "@/shared/components/icons";
import type { TimelineEntry } from "@/modules/conversations/presentation/utils/timeline";

/** Virtuoso counts the lines from here, so lines put above the first one get
 *  smaller numbers and the ones on screen keep theirs: nothing moves. */
const FIRST_INDEX = 1_000_000;
/** A guess for the lines not measured yet; each one is measured once drawn. */
const ESTIMATED_ROW_PX = 56;
/** How far past the screen lines are drawn, so a fast scroll finds them. */
const OVERSCAN = { top: 600, bottom: 400 };

const prefersReducedMotion = (): boolean =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

interface EdgeContext {
  /** The accessible name of the conversation. */
  label: string;
  isLoadingOlder: boolean;
  isOlderError: boolean;
  onLoadOlder: () => void;
}

/** Above the oldest line: the older page loading, or why it did not. */
function Header({ context }: { context?: EdgeContext }) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  if (context?.isOlderError) {
    return (
      <Flex direction="column" align="center" gap="1.5" pt="3" pb="1">
        <chakra.span fontSize="xs" color="text.muted">
          {t("timeline.olderError")}
        </chakra.span>
        <Button size="xs" variant="outline" onClick={context.onLoadOlder}>
          {tc("actions.retry")}
        </Button>
      </Flex>
    );
  }
  if (context?.isLoadingOlder) {
    return (
      <Flex direction="column" gap="2" pt="3" px="6" aria-busy>
        <chakra.span srOnly>{t("timeline.loadingOlder")}</chakra.span>
        <Skeleton h="9" w="40%" borderRadius="14px" />
        <Skeleton h="9" w="30%" borderRadius="14px" alignSelf="flex-end" />
      </Flex>
    );
  }
  return <Box h="2" />;
}

const Footer = () => <Box h="6" />;

/** The scroller is the log: it takes the keyboard, so the arrows and Page
 *  Up/Down read the conversation, and it carries the conversation's name.
 *  Lines come and go as it scrolls, so it announces nothing itself
 *  (`aria-live="off"`): the count of new messages is what is said. */
const Scroller = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { context?: EdgeContext }
>(function Scroller({ context, ...props }, ref) {
  return (
    <div
      {...props}
      ref={ref}
      tabIndex={0}
      role="log"
      aria-live="off"
      aria-label={context?.label}
      aria-busy={context?.isLoadingOlder}
    />
  );
});

/** What the conversation can ask of its timeline. */
export interface MessageTimelineHandle {
  /** Brings a loaded line to the middle of the screen. False when it is not
   *  among the loaded lines. */
  scrollToKey: (key: string) => boolean;
}

interface MessageTimelineProps {
  entries: readonly TimelineEntry[];
  /** The accessible name of the conversation. */
  label: string;
  hasOlder: boolean;
  isLoadingOlder: boolean;
  isOlderError: boolean;
  onLoadOlder: () => void;
  /** Draws one line. Must be stable. */
  renderEntry: (entry: TimelineEntry) => ReactNode;
  /** Goes up on each message written here: the conversation goes to its end. */
  sentCount: number;
  /** Whether the newest message is on screen. Must be stable. */
  onAtBottomChange?: (atBottom: boolean) => void;
  /** `scrollToKey`, for a quote that goes to the message it answers. */
  ref?: Ref<MessageTimelineHandle>;
}

/**
 * The messages of a conversation, virtualized: only the lines near the screen
 * are in the page, however many are loaded, each measured as drawn. It opens
 * at the newest; the older page loads as the top comes near, and stays where
 * the eye was. A new message follows the end only when the end is on screen;
 * otherwise a pill counts what came and goes down to it. A quote asks it to
 * bring the line it answers into view (`scrollToKey`).
 */
export function MessageTimeline({
  entries,
  label,
  hasOlder,
  isLoadingOlder,
  isOlderError,
  onLoadOlder,
  renderEntry,
  sentCount,
  onAtBottomChange,
  ref,
}: MessageTimelineProps) {
  const { t } = useTranslation("conversations");
  const virtuoso = useRef<VirtuosoHandle>(null);

  // Virtuoso takes the position in `data` here, whatever `firstItemIndex` is.
  useImperativeHandle(
    ref,
    () => ({
      scrollToKey: (key) => {
        const index = entries.findIndex((entry) => entry.key === key);
        if (index < 0 || !virtuoso.current) return false;
        // A jump, not a glide: the lines between may not be measured yet,
        // and Virtuoso corrects an instant scroll until the line is there.
        virtuoso.current.scrollToIndex({ index, align: "center" });
        return true;
      },
    }),
    [entries],
  );

  // The first line keeps its number; lines put above it take the ones before.
  const firstKey = entries[0]?.key ?? null;
  const [anchor, setAnchor] = useState({ key: firstKey, index: FIRST_INDEX });
  let firstIndex = anchor.index;
  if (anchor.key !== firstKey) {
    const at =
      anchor.key === null
        ? -1
        : entries.findIndex(({ key }) => key === anchor.key);
    firstIndex = at > 0 ? anchor.index - at : anchor.index;
    setAnchor({ key: firstKey, index: firstIndex });
  }

  // What came below the screen while the end was not on it.
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const [known, setKnown] = useState(entries);
  if (known !== entries) {
    setKnown(entries);
    if (!isAtBottom) {
      // New lines below the old first one: an older page goes above it, and
      // a line written here that became its stored message keeps its key.
      const before = new Set(known.map(({ key }) => key));
      const oldFirst = known[0]?.key;
      const from = entries.findIndex(({ key }) => key === oldFirst);
      const added =
        from < 0
          ? 0
          : entries
              .slice(from + 1)
              .filter(({ key, message }) => !before.has(key) && !message.fromMe)
              .length;
      if (added > 0) setUnseen((count) => count + added);
    }
  }

  const handleAtBottom = useCallback(
    (atBottom: boolean) => {
      setIsAtBottom(atBottom);
      if (atBottom) setUnseen(0);
      onAtBottomChange?.(atBottom);
    },
    [onAtBottomChange],
  );

  // A message written here takes the conversation to its end, wherever it was:
  // now, and once more after its line is measured.
  useEffect(() => {
    if (sentCount === 0) return;
    const toEnd = () =>
      virtuoso.current?.scrollToIndex({ index: "LAST", align: "end" });
    toEnd();
    const frame = requestAnimationFrame(toEnd);
    return () => cancelAnimationFrame(frame);
  }, [sentCount]);

  const goToEnd = () =>
    virtuoso.current?.scrollToIndex({
      index: "LAST",
      align: "end",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });

  const handleStartReached = () => {
    if (hasOlder && !isLoadingOlder && !isOlderError) onLoadOlder();
  };

  return (
    <Box position="relative" flex="1" minH={0} bg="chat.bg">
      <Box
        data-cy="chat-timeline"
        h="full"
        css={{
          "& [data-virtuoso-scroller]:focus-visible": {
            outline: "2px solid",
            outlineColor: "border.focus",
            outlineOffset: "-2px",
          },
        }}
      >
        <Virtuoso<TimelineEntry, EdgeContext>
          ref={virtuoso}
          style={{ height: "100%" }}
          data={entries}
          firstItemIndex={firstIndex}
          initialTopMostItemIndex={{ index: "LAST", align: "end" }}
          computeItemKey={(_, entry) => entry.key}
          defaultItemHeight={ESTIMATED_ROW_PX}
          increaseViewportBy={OVERSCAN}
          alignToBottom
          followOutput={(atBottom) => (atBottom ? "auto" : false)}
          atBottomStateChange={handleAtBottom}
          startReached={handleStartReached}
          context={{ label, isLoadingOlder, isOlderError, onLoadOlder }}
          components={{ Scroller, Header, Footer }}
          itemContent={(_, entry) => renderEntry(entry)}
        />
      </Box>
      <chakra.span role="status" srOnly>
        {unseen > 0 ? t("timeline.newMessages", { count: unseen }) : ""}
      </chakra.span>
      {!isAtBottom ? (
        <Button
          data-cy="chat-jump-to-end"
          position="absolute"
          bottom="4"
          insetEnd="6"
          size="xs"
          variant="outline"
          bg="bg.panel"
          borderRadius="full"
          boxShadow="md"
          aria-label={
            unseen > 0
              ? t("timeline.newMessages", { count: unseen })
              : t("timeline.toEnd")
          }
          onClick={goToEnd}
        >
          <Icon boxSize="3.5" aria-hidden>
            <FiArrowDown />
          </Icon>
          {unseen > 0 ? t("timeline.newMessages", { count: unseen }) : null}
        </Button>
      ) : null}
    </Box>
  );
}
