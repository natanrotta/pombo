import { useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { chakra, Icon, IconButton } from "@chakra-ui/react";
import {
  PopoverBody,
  PopoverContent,
  PopoverRoot,
  PopoverTrigger,
} from "@/components/ui/popover";
import { FiSmile } from "@/shared/components/icons";

/** The emojis people reach for in a support chat. A screen reader names each
 *  one by itself ("thumbs up"). */
export const COMMON_EMOJIS = [
  "😀",
  "😄",
  "😂",
  "🙂",
  "😉",
  "😊",
  "😍",
  "🥰",
  "😘",
  "🤗",
  "🤔",
  "😅",
  "😎",
  "🥳",
  "😢",
  "😭",
  "😮",
  "😡",
  "🙄",
  "😴",
  "👍",
  "👎",
  "👏",
  "🙌",
  "🙏",
  "👋",
  "🤝",
  "💪",
  "👀",
  "🎉",
  "❤️",
  "💙",
  "💚",
  "💜",
  "🔥",
  "✨",
  "⭐",
  "✅",
  "❌",
  "📌",
  "📎",
  "📞",
  "📦",
  "🚚",
  "💰",
  "🕒",
  "📅",
  "☕",
] as const;

const COLUMNS = 8;

interface EmojiPickerProps {
  /** The emoji chosen; the picker closes. */
  onSelect: (emoji: string) => void;
  /** The name of the button ("Emoji"). */
  label: string;
  /** Where the focus goes once a choice closes the picker (the text being
   *  written); the button by default. */
  finalFocusRef?: RefObject<HTMLElement | null>;
  isDisabled?: boolean;
}

/**
 * A quiet smile button (`.ib`) that opens a grid of common emojis. The arrows,
 * Home and End move through the grid; Enter or a click picks one; Esc closes
 * it and gives the focus back.
 */
export function EmojiPicker({
  onSelect,
  label,
  finalFocusRef,
  isDisabled = false,
}: EmojiPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const moveTo = (index: number) => {
    const next = Math.max(0, Math.min(COMMON_EMOJIS.length - 1, index));
    setActive(next);
    buttons.current[next]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = {
      ArrowRight: active + 1,
      ArrowLeft: active - 1,
      ArrowDown: active + COLUMNS,
      ArrowUp: active - COLUMNS,
      Home: 0,
      End: COMMON_EMOJIS.length - 1,
    };
    if (event.key in step) {
      event.preventDefault();
      moveTo(step[event.key]);
    }
  };

  return (
    <PopoverRoot
      open={isOpen}
      onOpenChange={({ open }) => setIsOpen(open)}
      positioning={{ placement: "top-start" }}
      initialFocusEl={() => buttons.current[active] ?? null}
      finalFocusEl={() => finalFocusRef?.current ?? null}
      lazyMount
      unmountOnExit
    >
      <PopoverTrigger asChild>
        <IconButton
          aria-label={label}
          variant={"quiet" as "ghost"}
          size="xs"
          disabled={isDisabled}
          data-cy="emoji-picker"
        >
          <Icon boxSize={4}>
            <FiSmile />
          </Icon>
        </IconButton>
      </PopoverTrigger>
      <PopoverContent w="auto">
        <PopoverBody p="1.5">
          <chakra.div
            role="group"
            aria-label={label}
            display="grid"
            gridTemplateColumns={`repeat(${COLUMNS}, 32px)`}
            gap="0.5"
            onKeyDown={handleKeyDown}
          >
            {COMMON_EMOJIS.map((emoji, index) => (
              <chakra.button
                key={emoji}
                ref={(element: HTMLButtonElement | null) => {
                  buttons.current[index] = element;
                }}
                type="button"
                tabIndex={index === active ? 0 : -1}
                onFocus={() => setActive(index)}
                onClick={() => {
                  setIsOpen(false);
                  onSelect(emoji);
                }}
                boxSize="8"
                display="grid"
                placeItems="center"
                fontSize="lg"
                borderRadius="md"
                transition="background 150ms ease"
                _hover={{ bg: "bg.hover" }}
                _focusVisible={{
                  outline: "2px solid",
                  outlineColor: "border.focus",
                  outlineOffset: "-2px",
                }}
              >
                {emoji}
              </chakra.button>
            ))}
          </chakra.div>
        </PopoverBody>
      </PopoverContent>
    </PopoverRoot>
  );
}
