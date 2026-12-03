import { defineRecipe } from "@chakra-ui/react";

// Single-slot component recipes. `createSystem` merges them over Chakra v3's
// default recipes. The multi-part components are in `slot-recipes.ts`.

// One curve for every interactive surface, the prototype's `.2,.8,.2,1`.
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

// The keyboard focus of every control: a 2px ink outline, 2px away
// (`:focus-visible{outline:2px solid var(--text)}`).
const focusRing = {
  outlineWidth: "2px",
  outlineStyle: "solid",
  outlineColor: "border.brand",
  outlineOffset: "2px",
} as const;

export const buttonRecipe = defineRecipe({
  base: {
    // Canonical button shape (`.btn`): an 8px corner, the interface weight.
    // Call sites must NOT override `borderRadius`/`rounded`.
    borderRadius: "md",
    fontWeight: "500",
    letterSpacing: "-0.011em",
    whiteSpace: "nowrap",
    transitionProperty:
      "background-color, border-color, color, box-shadow, transform, opacity",
    transitionDuration: "150ms",
    transitionTimingFunction: EASE,
    // A press settles the button a hair into the page.
    _active: { transform: "scale(0.98)" },
    // Chakra's ring binds to `colorPalette.focusRing`; restating the outline on
    // `_focusVisible` beats it whatever the call site's `colorPalette`.
    _focusVisible: focusRing,
    _disabled: { opacity: 0.4, cursor: "not-allowed", boxShadow: "none" },
  },
  variants: {
    variant: {
      // Primary (`.btn-dark`): ink with white text on light, paper with ink
      // text on dark, a light top edge. No gradient, no glow.
      solid: {
        bg: "bg.brand.solid",
        color: "text.onBrand",
        borderWidth: "1px",
        borderColor: "transparent",
        boxShadow: "shadow.solid",
        _hover: { bg: "bg.brand.solid-hover" },
        _active: { bg: "bg.brand.solid-active", transform: "scale(0.98)" },
        // A solid button that opens a menu keeps its fill while open.
        _expanded: { bg: "bg.brand.solid-hover" },
      },
      // Secondary (`.btn`): the panel color, a hairline edge and a contact
      // shadow — the everyday action.
      outline: {
        borderWidth: "1px",
        borderColor: "border.default",
        color: "text.primary",
        bg: "bg.surface",
        boxShadow: "shadow.control",
        _hover: { bg: "bg.muted", borderColor: "border.strong" },
        _active: { bg: "bg.hover", transform: "scale(0.98)" },
        _expanded: { bg: "bg.muted", borderColor: "border.strong" },
      },
      // Quiet text action (`.btn-ghost`): gray text, a wash on hover.
      ghost: {
        color: "text.secondary",
        bg: "transparent",
        borderWidth: "1px",
        borderColor: "transparent",
        _hover: { bg: "bg.hover", color: "text.primary" },
        _active: { bg: "bg.active", transform: "scale(0.98)" },
        _expanded: { bg: "bg.hover", color: "text.primary" },
      },
      // An icon-only tool (`.ib`): the faintest ink until it is pointed at.
      quiet: {
        color: "text.muted",
        bg: "transparent",
        _hover: { bg: "bg.hover", color: "text.primary" },
        _active: { bg: "bg.active", transform: "scale(0.98)" },
        _expanded: { bg: "bg.hover", color: "text.primary" },
        _pressed: { bg: "bg.hover", color: "text.primary" },
      },
      // A soft neutral wash, ink text.
      subtle: {
        bg: "bg.hover",
        color: "text.primary",
        _hover: { bg: "bg.active" },
        _active: { bg: "bg.active", transform: "scale(0.98)" },
      },
      // Destructive secondary action (`.btn-red`): the outline shape with red
      // text, a red wash on hover.
      dangerOutline: {
        borderWidth: "1px",
        borderColor: "border.default",
        color: "status.error.fg",
        bg: "bg.surface",
        boxShadow: "shadow.control",
        _hover: { bg: "status.error.bg", borderColor: "status.error.border" },
        _active: { bg: "status.error.bg", transform: "scale(0.98)" },
      },
      // Destructive primary action (`.btn-red-solid`).
      danger: {
        bg: "status.error.solid",
        // Not `text.onBrand`: that one turns dark in dark mode.
        color: "white",
        borderWidth: "1px",
        borderColor: "transparent",
        boxShadow: "shadow.control",
        _hover: { bg: "status.error.solid-hover" },
        _active: { bg: "status.error.solid-hover", transform: "scale(0.98)" },
      },
    },
    // The prototype's heights: 26 (`.btn-xs`), 32 (`.btn`), 36 (a large
    // action). Declared here so the default is `sm`; Chakra's is `md`.
    size: {
      "2xs": {
        h: "22px",
        minW: "22px",
        fontSize: "2xs",
        px: "2",
        gap: "1",
        borderRadius: "sm",
        _icon: { width: "3", height: "3" },
      },
      xs: {
        h: "26px",
        minW: "26px",
        fontSize: "xs",
        px: "2.5",
        gap: "1.5",
        borderRadius: "7px",
        _icon: { width: "3.5", height: "3.5" },
      },
      sm: {
        h: "8",
        minW: "8",
        px: "3",
        fontSize: "sm",
        gap: "1.5",
        _icon: { width: "4", height: "4" },
      },
      md: {
        h: "9",
        minW: "9",
        fontSize: "sm",
        px: "3.5",
        gap: "2",
        _icon: { width: "4", height: "4" },
      },
      lg: {
        h: "10",
        minW: "10",
        fontSize: "md",
        px: "4",
        gap: "2",
        _icon: { width: "4.5", height: "4.5" },
      },
      xl: {
        h: "11",
        minW: "11",
        fontSize: "md",
        px: "5",
        gap: "2.5",
        _icon: { width: "5", height: "5" },
      },
      "2xl": {
        h: "14",
        minW: "14",
        fontSize: "lg",
        px: "7",
        gap: "3",
        _icon: { width: "6", height: "6" },
      },
    },
  },
  defaultVariants: {
    variant: "solid",
    size: "sm",
  },
});

// The pill (`.pl`): a rounded, tinted chip with a dot. `StatusBadge` paints it.
export const badgeRecipe = defineRecipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "1.5",
    borderRadius: "full",
    fontWeight: "500",
    letterSpacing: "-0.006em",
    lineHeight: "1",
    textTransform: "none",
    whiteSpace: "nowrap",
  },
  variants: {
    size: {
      sm: { h: "5", px: "2", fontSize: "2xs" },
      md: { h: "22px", px: "2.5", fontSize: "xs" },
      lg: { h: "6", px: "3", fontSize: "xs" },
    },
  },
  defaultVariants: { size: "md" },
});

// Shared field chrome (`.inp`) — the one border language of every form field
// (Input, Textarea, native Select, NumberInput, and every hand-rolled trigger
// that spreads or mirrors it).
export const fieldBase = {
  borderRadius: "md",
  bg: "bg.surface",
  borderColor: "border.default",
  borderWidth: "1px",
  boxShadow: "none",
  color: "text.primary",
  // 16px on phones: below that, iOS Safari zooms into a focused field.
  fontSize: { base: "16px", md: "sm" },
  letterSpacing: "-0.011em",
  transitionProperty: "border-color, box-shadow, background-color",
  transitionDuration: "150ms",
  transitionTimingFunction: EASE,
  _hover: { borderColor: "border.strong" },
  // Focus darkens the edge and adds a soft 3px halo (`--focus`).
  _focusVisible: {
    borderColor: "border.focus",
    bg: "bg.surface",
    boxShadow: "input-focus",
  },
  _invalid: {
    borderColor: "status.error.fg",
    _focusVisible: { borderColor: "status.error.fg", boxShadow: "input-error" },
  },
  // Lighter than `text.muted`: an example must never read as a filled value.
  _placeholder: {
    color: "text.placeholder",
    fontSize: { base: "16px", md: "sm" },
  },
  _disabled: {
    borderColor: "border.subtle",
    bg: "bg.muted",
    boxShadow: "none",
    opacity: 0.6,
    cursor: "not-allowed",
  },
  _readOnly: {
    borderColor: "border.subtle",
    bg: "bg.muted",
    boxShadow: "none",
    cursor: "default",
    _focusVisible: { borderColor: "border.default", boxShadow: "none" },
  },
} as const;

// The `outline` variant restates `fieldBase`: Chakra's default `outline` ships
// a `focusVisibleRing` bound to `colorPalette.focusRing`, which beats `base`.
const fieldOutlineVariant = { ...fieldBase, focusVisibleRing: "none" } as const;

/** The height of a field: 40px on phones (the text is 16px there), 32px from md. */
export const FIELD_HEIGHT = { base: "40px", md: "32px" } as const;

export const inputRecipe = defineRecipe({
  base: { ...fieldBase, h: FIELD_HEIGHT, px: "2.5" },
  variants: { variant: { outline: fieldOutlineVariant } },
  defaultVariants: { variant: "outline" },
});

export const textareaRecipe = defineRecipe({
  base: { ...fieldBase, px: "2.5", py: "2", lineHeight: "1.5" },
  variants: { variant: { outline: fieldOutlineVariant } },
  defaultVariants: { variant: "outline" },
});

// `Heading` always draws on the heading family with the title rhythm. Chakra's
// own recipe hands each size to a default text style that carries its own
// `lineHeight`, and a variant beats `base` — so the rhythm is restated per size.
const headingRhythm = { lineHeight: "1.3", letterSpacing: "-0.015em" } as const;

export const headingRecipe = defineRecipe({
  base: {
    fontFamily: "heading",
    fontWeight: "600",
    ...headingRhythm,
  },
  variants: {
    size: {
      xs: { textStyle: "xs", ...headingRhythm },
      sm: { textStyle: "sm", ...headingRhythm },
      md: { textStyle: "md", ...headingRhythm },
      lg: { textStyle: "lg", ...headingRhythm },
      xl: { textStyle: "xl", ...headingRhythm },
      "2xl": { textStyle: "2xl", lineHeight: "1.2", letterSpacing: "-0.02em" },
      "3xl": { textStyle: "3xl", lineHeight: "1.2", letterSpacing: "-0.025em" },
      "4xl": {
        textStyle: "4xl",
        lineHeight: "1.15",
        letterSpacing: "-0.025em",
      },
      "5xl": { textStyle: "5xl", lineHeight: "1.1", letterSpacing: "-0.03em" },
      "6xl": { textStyle: "6xl", lineHeight: "1.1", letterSpacing: "-0.03em" },
      "7xl": { textStyle: "7xl", lineHeight: "1.1", letterSpacing: "-0.03em" },
    },
  },
});

// Skeletons: a soft pulse between the two quiet grays; `pulse` is Chakra's
// keyframe, and reduced motion collapses it.
export const skeletonRecipe = defineRecipe({
  variants: {
    variant: {
      pulse: { background: "bg.hover" },
    },
  },
});
