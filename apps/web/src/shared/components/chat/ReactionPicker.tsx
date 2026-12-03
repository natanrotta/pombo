import { useRef, useState, type KeyboardEvent } from "react";
import { chakra } from "@chakra-ui/react";
import { sameEmoji } from "./sameEmoji";

interface ReactionPickerProps {
  /** The reactions offered, in order. */
  options: readonly string[];
  /** Ours now; `null` for none. */
  selected: string | null;
  /** The one picked: the caller adds it, changes to it or, when it is the
   *  one already chosen, takes it back. */
  onPick: (emoji: string) => void;
  /** The name of the row ("Reações"). */
  label: string;
}

/**
 * The reactions offered on a message (`.rxp`): a row of round emojis, ours
 * pressed. A toolbar: one stop of Tab, the arrows (and Home, End) move, Enter,
 * Space or a click picks. It starts on ours, or on the first.
 */
export function ReactionPicker({
  options,
  selected,
  onPick,
  label,
}: ReactionPickerProps) {
  const selectedIndex =
    selected === null
      ? -1
      : options.findIndex((emoji) => sameEmoji(emoji, selected));
  const [active, setActive] = useState(Math.max(0, selectedIndex));
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = options.length - 1;
    const step: Record<string, number> = {
      ArrowRight: active === last ? 0 : active + 1,
      ArrowLeft: active === 0 ? last : active - 1,
      Home: 0,
      End: last,
    };
    if (!(event.key in step)) return;
    event.preventDefault();
    const next = step[event.key];
    setActive(next);
    buttons.current[next]?.focus();
  };

  return (
    <chakra.div
      role="toolbar"
      aria-label={label}
      data-cy="reaction-picker"
      display="flex"
      gap="0.5"
      onKeyDown={handleKeyDown}
    >
      {options.map((emoji, index) => {
        const isOn = index === selectedIndex;
        return (
          <chakra.button
            key={emoji}
            ref={(element: HTMLButtonElement | null) => {
              buttons.current[index] = element;
            }}
            type="button"
            aria-label={emoji}
            aria-pressed={isOn}
            tabIndex={index === active ? 0 : -1}
            onFocus={() => setActive(index)}
            onClick={() => onPick(emoji)}
            data-cy="reaction-option"
            boxSize="9"
            display="grid"
            placeItems="center"
            borderRadius="full"
            fontSize="xl"
            lineHeight="1"
            bg={isOn ? "bg.active" : "transparent"}
            transition="transform 150ms ease, background-color 150ms ease"
            _hover={{
              bg: "bg.hover",
              transform: "scale(1.2)",
              // Still, with less motion: only the tint says it.
              _motionReduce: { transform: "none" },
            }}
            _focusVisible={{
              outline: "2px solid",
              outlineColor: "border.focus",
              outlineOffset: "1px",
            }}
          >
            {emoji}
          </chakra.button>
        );
      })}
    </chakra.div>
  );
}
