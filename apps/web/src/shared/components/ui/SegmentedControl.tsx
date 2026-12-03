import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Box, chakra, Flex, Text } from "@chakra-ui/react";
import {
  segmentedCard,
  segmentedCardGrid,
  segmentedGrid,
  segmentedItem,
  segmentedTile,
  segmentedTrack,
} from "@/shared/components/ui/segmented";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** A 12px glyph before the label. */
  icon?: ReactNode;
  /** Only the icon shows; the label stays as the accessible name. */
  iconOnly?: boolean;
  disabled?: boolean;
  /** `card` only: a line under the label. */
  description?: string;
  /** `card` only: a picture of the choice above the label (a theme). */
  preview?: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** The accessible name of the group ("Modo de resposta"). */
  ariaLabel: string;
  /** Stretch the options to the container's width. */
  isFitted?: boolean;
  /** `track`: side by side on a gray track (`.seg`). `grid`: tiles, three a
   *  row, for many choices with an icon each (`.tyg`). `card`: option cards,
   *  three a row, with a description or a preview and a radio dot (`.ocard`),
   *  for a preference whose choices need showing. */
  variant?: "track" | "grid" | "card";
}

/**
 * The segmented control (`.seg`): one choice among two to four, side by side.
 * A radio group for assistive tech: arrows move the choice, Tab enters and
 * leaves it at the selected option.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  isFitted = false,
  variant = "track",
}: SegmentedControlProps<T>) {
  const isGrid = variant === "grid";
  const isCard = variant === "card";
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.filter((option) => !option.disabled);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ];
    const edge = { Home: 0, End: enabled.length - 1 }[event.key];
    if (step === undefined && edge === undefined) return;
    event.preventDefault();
    const current = enabled.findIndex((option) => option.value === value);
    const nextIndex =
      edge ?? (current + (step ?? 0) + enabled.length) % enabled.length;
    const next = enabled[nextIndex];
    if (!next) return;
    onChange(next.value);
    refs.current[options.indexOf(next)]?.focus();
  };

  return (
    <Flex
      role="radiogroup"
      aria-label={ariaLabel}
      data-cy="segmented-control"
      data-variant={variant}
      {...(isCard
        ? segmentedCardGrid
        : isGrid
          ? segmentedGrid
          : segmentedTrack)}
      display={
        isGrid || isCard ? "grid" : isFitted ? "flex" : segmentedTrack.display
      }
      w={isFitted || isGrid || isCard ? "full" : undefined}
    >
      {options.map((option, index) => {
        const isActive = option.value === value;
        if (isCard) {
          return (
            <chakra.button
              key={option.value}
              ref={(element: HTMLButtonElement | null) => {
                refs.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={isActive}
              tabIndex={isActive ? 0 : -1}
              disabled={option.disabled}
              onClick={() => onChange(option.value)}
              onKeyDown={handleKeyDown}
              _disabled={{ opacity: 0.4, cursor: "not-allowed" }}
              {...segmentedCard(isActive)}
              p={option.preview ? "2" : "3.5"}
            >
              {option.preview ? <Box aria-hidden>{option.preview}</Box> : null}
              <Flex
                align="center"
                gap={option.preview ? "2.5" : "3.5"}
                px={option.preview ? "1" : "0.5"}
                pt={option.preview ? "2.5" : 0}
                pb={option.preview ? "0.5" : 0}
              >
                {option.icon ? (
                  <chakra.span
                    data-icon=""
                    display="inline-flex"
                    flexShrink={0}
                    color="text.secondary"
                    aria-hidden
                  >
                    {option.icon}
                  </chakra.span>
                ) : null}
                <Flex direction="column" flex="1" minW={0} textAlign="start">
                  <Text fontSize="sm" fontWeight="600" color="text.primary">
                    {option.label}
                  </Text>
                  {option.description ? (
                    <Text fontSize="xs" color="text.muted">
                      {option.description}
                    </Text>
                  ) : null}
                </Flex>
                <Box
                  aria-hidden
                  boxSize="4"
                  flexShrink={0}
                  borderRadius="full"
                  borderWidth={isActive ? "5px" : "1px"}
                  borderColor={isActive ? "border.brand" : "border.strong"}
                  transition="border-width 150ms ease, border-color 150ms ease"
                />
              </Flex>
            </chakra.button>
          );
        }
        return (
          <chakra.button
            key={option.value}
            ref={(element: HTMLButtonElement | null) => {
              refs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-label={option.iconOnly ? option.label : undefined}
            tabIndex={isActive ? 0 : -1}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            onKeyDown={handleKeyDown}
            display="inline-flex"
            alignItems="center"
            justifyContent="center"
            gap="1.5"
            minW="0"
            flex={isFitted && !isGrid ? 1 : undefined}
            _disabled={{ opacity: 0.4, cursor: "not-allowed" }}
            {...(isGrid ? segmentedTile(isActive) : segmentedItem(isActive))}
          >
            {option.icon ? (
              <chakra.span
                data-icon=""
                display="inline-flex"
                flexShrink={0}
                boxSize={isGrid ? "3.5" : "3"}
                aria-hidden
              >
                {option.icon}
              </chakra.span>
            ) : null}
            {option.iconOnly ? null : option.label}
          </chakra.button>
        );
      })}
    </Flex>
  );
}
