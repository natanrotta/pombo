import { defineSlotRecipe } from "@chakra-ui/react";
import {
  cardAnatomy,
  comboboxAnatomy,
  dialogAnatomy,
  drawerAnatomy,
  hoverCardAnatomy,
  menuAnatomy,
  popoverAnatomy,
  selectAnatomy,
  tabsAnatomy,
  tooltipAnatomy,
} from "@chakra-ui/react/anatomy";
import { dialogMotion, popMotion } from "./animations";

/**
 * The chrome of every compound component, restated so the stock Chakra parts
 * and the hand-built ones read as one product:
 *
 * - **Titles** sit on the heading family at the interface weight (500) with
 *   the title tracking — never bold.
 * - **Floating layers** (menu, select, combobox, popover, hover card) share one
 *   shape: `xl` radius, the `bg.panel` elevated surface, the `lg` elevation
 *   (which carries its own hairline ring) and a 4px inner gutter. Their items
 *   are `md`-rounded rows highlighted with the same neutral `bg.hover` wash.
 * - **Modals and drawers** use the `2xl` radius and elevation over a softly
 *   blurred backdrop, so the page behind recedes instead of going black.
 * - **Tooltips** are ink chips (paper in dark), the same tone as the primary
 *   button.
 *
 * Open/close motion comes from `animations.ts` (pop for floating layers, a
 * rise for dialogs); sizes stay Chakra's.
 */
const titleSlot = {
  fontFamily: "heading",
  fontWeight: "500",
  letterSpacing: "-0.02em",
} as const;

const floatingContent = {
  bg: "bg.panel",
  borderRadius: "xl",
  boxShadow: "lg",
  borderWidth: "0",
  transformOrigin: "var(--transform-origin)",
  ...popMotion,
} as const;

const floatingItem = {
  borderRadius: "md",
  transitionProperty: "background-color, color",
  transitionDuration: "120ms",
  _highlighted: { bg: "bg.hover" },
} as const;

const backdrop = {
  bg: "bg.overlay",
  backdropFilter: "blur(6px)",
} as const;

export const dialogSlotRecipe = defineSlotRecipe({
  slots: dialogAnatomy.keys(),
  base: {
    title: titleSlot,
    backdrop,
    content: { bg: "bg.panel", borderRadius: "2xl", boxShadow: "2xl" },
  },
  variants: {
    // `scale` is Chakra's default preset for every dialog; its own keyframes
    // live in the variant, so ours must too to win.
    motionPreset: { scale: { content: dialogMotion } },
  },
});

export const drawerSlotRecipe = defineSlotRecipe({
  slots: drawerAnatomy.keys(),
  base: {
    title: titleSlot,
    backdrop,
    content: { bg: "bg.panel", boxShadow: "2xl" },
  },
});

export const cardSlotRecipe = defineSlotRecipe({
  slots: cardAnatomy.keys(),
  base: {
    title: titleSlot,
    root: { borderRadius: "xl" },
  },
  variants: {
    variant: {
      outline: {
        root: { bg: "bg.surface", borderColor: "border.subtle", boxShadow: "shadow.card" },
      },
      elevated: {
        root: { bg: "bg.surface", boxShadow: "md" },
      },
      subtle: {
        root: { bg: "bg.muted" },
      },
    },
  },
});

export const popoverSlotRecipe = defineSlotRecipe({
  slots: popoverAnatomy.keys(),
  base: {
    title: titleSlot,
    content: { ...floatingContent, "--popover-bg": "colors.bg.panel" },
  },
});

export const hoverCardSlotRecipe = defineSlotRecipe({
  slots: hoverCardAnatomy.keys(),
  base: {
    content: { ...floatingContent, "--hovercard-bg": "colors.bg.panel" },
  },
});

export const menuSlotRecipe = defineSlotRecipe({
  slots: menuAnatomy.keys(),
  base: {
    content: { ...floatingContent, "--menu-bg": "colors.bg.panel" },
    item: floatingItem,
    itemGroupLabel: { fontWeight: "500", color: "text.muted", textStyle: "xs" },
    separator: { bg: "border.subtle", mx: "-1" },
  },
  variants: {
    variant: {
      subtle: { item: { _highlighted: { bg: "bg.hover" } } },
    },
    size: {
      md: { content: { padding: "1" }, item: { px: "2.5", py: "1.5" } },
    },
  },
});

export const selectSlotRecipe = defineSlotRecipe({
  slots: selectAnatomy.keys(),
  base: {
    content: { ...floatingContent, padding: "1" },
    item: floatingItem,
  },
});

export const comboboxSlotRecipe = defineSlotRecipe({
  slots: comboboxAnatomy.keys(),
  base: {
    content: { ...floatingContent, padding: "1" },
    item: floatingItem,
  },
});

export const tooltipSlotRecipe = defineSlotRecipe({
  slots: tooltipAnatomy.keys(),
  base: {
    content: {
      "--tooltip-bg": "colors.bg.ink",
      color: "text.onInk",
      borderRadius: "md",
      fontWeight: "500",
      boxShadow: "md",
      px: "2",
      py: "1",
    },
  },
});

// Tabs: the interface weight on every trigger, and a soft color fade between
// states instead of a snap.
export const tabsSlotRecipe = defineSlotRecipe({
  slots: tabsAnatomy.keys(),
  base: {
    trigger: {
      fontWeight: "500",
      transitionProperty: "color, background-color, box-shadow",
      transitionDuration: "160ms",
    },
  },
});
