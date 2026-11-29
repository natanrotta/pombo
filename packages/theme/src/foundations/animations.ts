import { defineAnimationStyles, defineKeyframes } from "@chakra-ui/react";

/**
 * How every floating layer and modal enters and leaves. One vocabulary, so a
 * menu, a select, a popover and a dialog all feel made by the same hand:
 *
 * - **Pop** (menu, select, combobox, popover, hover card): grows from 96% at
 *   the trigger (`--transform-origin`, set by the positioner) while fading in
 *   — quick, 180ms — and shrinks away faster than it came (120ms).
 * - **Dialog**: rises 12px while scaling from 97%, 260ms on the shared
 *   decelerating curve; leaves in 160ms, dropping back a little.
 *
 * Only `opacity` and `transform` animate, so it all runs on the compositor.
 * Chakra already disables these under `prefers-reduced-motion`.
 */
export const keyframes = defineKeyframes({
  "pombo-pop-in": {
    from: { opacity: 0, transform: "scale(0.96)" },
    to: { opacity: 1, transform: "scale(1)" },
  },
  "pombo-pop-out": {
    from: { opacity: 1, transform: "scale(1)" },
    to: { opacity: 0, transform: "scale(0.97)" },
  },
  "pombo-dialog-in": {
    from: { opacity: 0, transform: "translateY(12px) scale(0.97)" },
    to: { opacity: 1, transform: "translateY(0) scale(1)" },
  },
  "pombo-dialog-out": {
    from: { opacity: 1, transform: "translateY(0) scale(1)" },
    to: { opacity: 0, transform: "translateY(6px) scale(0.98)" },
  },
});

const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";

export const animationStyles = defineAnimationStyles({
  "pombo-pop-in": {
    value: {
      animationName: "pombo-pop-in",
      animationDuration: "180ms",
      animationTimingFunction: EASE_OUT,
    },
  },
  "pombo-pop-out": {
    value: {
      animationName: "pombo-pop-out",
      animationDuration: "120ms",
      animationTimingFunction: EASE_IN,
    },
  },
});

/** Slot styles for a floating layer's content (`_open` / `_closed`). */
export const popMotion = {
  _open: { animationStyle: "pombo-pop-in", animationDuration: "180ms" },
  _closed: { animationStyle: "pombo-pop-out", animationDuration: "120ms" },
} as const;

/** Slot styles for a dialog's content, applied through its motion preset. */
export const dialogMotion = {
  _open: {
    animationName: "pombo-dialog-in",
    animationDuration: "260ms",
    animationTimingFunction: EASE_OUT,
  },
  _closed: {
    animationName: "pombo-dialog-out",
    animationDuration: "160ms",
    animationTimingFunction: EASE_IN,
  },
} as const;
