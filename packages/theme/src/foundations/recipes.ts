import { defineRecipe } from "@chakra-ui/react";

// Single-slot component recipes. `createSystem` merges them over Chakra v3's
// default recipes. The multi-part components are in `slot-recipes.ts`.

// One easing for every interactive surface: a quick, decelerating curve that
// settles without bounce. Shared by buttons and fields so the whole product
// moves with the same hand.
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";

export const buttonRecipe = defineRecipe({
  base: {
    // Canonical button shape: softly rounded, interface weight (500). Every
    // `<Button>` inherits this radius — call sites must NOT override
    // `borderRadius`/`rounded` so the whole app stays uniform.
    borderRadius: "md",
    fontWeight: "500",
    letterSpacing: "-0.005em",
    transitionProperty: "background-color, border-color, color, box-shadow, transform, opacity",
    transitionDuration: "160ms",
    transitionTimingFunction: EASE_OUT,
    // Calm hover (no lift); a press settles the button a hair into the page.
    _active: { transform: "scale(0.98)" },
    // Keep the a11y keyboard focus ring but recolor it to the ink focus color. Chakra's
    // default button ring binds to `colorPalette.focusRing` (grey); overriding
    // the outline color directly on `_focusVisible` beats it deterministically
    // regardless of a call site's `colorPalette`, so every button focuses the same.
    _focusVisible: { outlineColor: "border.focus", outlineOffset: "2px" },
  },
  variants: {
    variant: {
      // Primary: flat ink with white text on light, paper with ink text on
      // dark. No gradient, no glow.
      solid: {
        bg: "bg.brand.solid",
        color: "text.onBrand",
        boxShadow: "shadow.control",
        _hover: { bg: "bg.brand.solid-hover" },
        _active: { bg: "bg.brand.solid-active", transform: "scale(0.98)" },
        // A solid button that opens a menu keeps its fill while open (Chakra's
        // default `_expanded` would paint `colorPalette.solid`).
        _expanded: { bg: "bg.brand.solid-hover" },
      },
      // Quiet filled action: a soft neutral wash, ink text.
      subtle: {
        bg: "bg.hover",
        color: "text.primary",
        _hover: { bg: "bg.active" },
        _active: { bg: "bg.active", transform: "scale(0.98)" },
      },
      ghost: {
        color: "text.primary",
        bg: "transparent",
        _hover: { bg: "bg.hover" },
        _active: { bg: "bg.active", transform: "scale(0.98)" },
        _expanded: { bg: "bg.hover" },
      },
      // Secondary: a white chip with a hairline edge and a contact shadow —
      // the everyday action button. `borderWidth` is explicit so the
      // edge is identical everywhere, whatever Chakra's default outline sets.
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
      // Destructive secondary action (e.g. "Delete" next to a primary CTA): the
      // `outline` shape in the error palette.
      dangerOutline: {
        borderWidth: "1px",
        borderColor: "status.error.border",
        color: "status.error.fg",
        bg: "bg.surface",
        boxShadow: "shadow.control",
        _hover: { bg: "status.error.bg" },
        _active: { bg: "status.error.bg", transform: "scale(0.98)" },
      },
      danger: {
        bg: "red.600",
        // Not `text.onBrand`: that one turns dark in dark mode.
        color: "white",
        boxShadow: "shadow.control",
        _hover: { bg: "red.700" },
        _active: { bg: "red.800", transform: "scale(0.98)" },
      },
    },
    // Sizes mirror Chakra v3's defaults verbatim; declared locally so the
    // recipe can set `size: "sm"` as the default; v3's built-in recipe defaults
    // to "md", which would silently grow every unsized Button.
    size: {
      "2xs": {
        h: "6",
        minW: "6",
        textStyle: "xs",
        px: "2",
        gap: "1",
        _icon: { width: "3.5", height: "3.5" },
      },
      xs: {
        h: "8",
        minW: "8",
        textStyle: "xs",
        px: "2.5",
        gap: "1",
        _icon: { width: "4", height: "4" },
      },
      sm: {
        h: "9",
        minW: "9",
        px: "3.5",
        textStyle: "sm",
        gap: "2",
        _icon: { width: "4", height: "4" },
      },
      md: {
        h: "10",
        minW: "10",
        textStyle: "sm",
        px: "4",
        gap: "2",
        _icon: { width: "5", height: "5" },
      },
      lg: {
        h: "11",
        minW: "11",
        textStyle: "md",
        px: "5",
        gap: "3",
        _icon: { width: "5", height: "5" },
      },
      xl: {
        h: "12",
        minW: "12",
        textStyle: "md",
        px: "5",
        gap: "2.5",
        _icon: { width: "5", height: "5" },
      },
      "2xl": {
        h: "16",
        minW: "16",
        textStyle: "lg",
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

// A small pill.
export const badgeRecipe = defineRecipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: 1,
    borderRadius: "full",
    fontWeight: "500",
    fontSize: "2xs",
    letterSpacing: "0.01em",
    lineHeight: 1.3,
    px: 2,
    py: 0.5,
    textTransform: "none",
    whiteSpace: "nowrap",
  },
});

// Shared "outline" field chrome — the single source of truth for the border
// language across every form field (Input, Textarea, native Select,
// NumberInput, and every hand-rolled field trigger that spreads or mirrors it).
export const fieldBase = {
  borderRadius: "md",
  bg: "bg.surface",
  borderColor: "border.default",
  borderWidth: "1px",
  boxShadow: "shadow.control",
  color: "text.primary",
  fontSize: { base: "16px", md: "sm" },
  transitionProperty: "border-color, box-shadow, background-color",
  transitionDuration: "160ms",
  transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
  // The hairline darkens on hover; focus darkens it further and adds a soft
  // 3px halo, so the active field is unmistakable without color.
  _hover: { borderColor: "border.strong" },
  _focusVisible: {
    borderColor: "border.focus",
    bg: "bg.surface",
    boxShadow: "input-focus",
  },
  _invalid: {
    borderColor: "status.error.fg",
  },
  // `text.placeholder`, one step lighter than `text.muted`: an example
  // ("01310-100", "Av. Paulista") must never read as a filled value.
  _placeholder: { color: "text.placeholder", fontSize: "sm" },
  _disabled: {
    borderColor: "border.subtle",
    bg: "bg.muted",
    boxShadow: "none",
    opacity: 0.7,
    cursor: "not-allowed",
  },
  _readOnly: {
    borderColor: "border.default",
    bg: "bg.muted",
    boxShadow: "none",
    cursor: "default",
    _focusVisible: { borderColor: "border.default", boxShadow: "none" },
  },
} as const;

// The `outline` variant override is the linchpin of the field standard.
// Chakra v3's DEFAULT input/textarea recipe ships `outline` with
// `focusVisibleRing: "inside"` bound to `colorPalette.focusRing` (grey), and our
// custom recipe previously overrode only `base` — so that grey ring survived the
// config merge and overrode `fieldBase`'s `_focusVisible` on every field
// (the "grey focused input" bug). Re-asserting `fieldBase` in the variant and
// setting `focusVisibleRing: "none"` kills the ring so our edge + halo wins.
const fieldOutlineVariant = { ...fieldBase, focusVisibleRing: "none" } as const;

export const inputRecipe = defineRecipe({
  // 40px everywhere: the text stays 16px on phones (iOS anti-zoom), so a
  // taller box only made every form look oversized there.
  base: { ...fieldBase, h: "40px" },
  variants: { variant: { outline: fieldOutlineVariant } },
  defaultVariants: { variant: "outline" },
});

export const textareaRecipe = defineRecipe({
  base: { ...fieldBase },
  variants: { variant: { outline: fieldOutlineVariant } },
  defaultVariants: { variant: "outline" },
});

// `Heading` always draws on the heading family with the title rhythm. Chakra's
// own recipe hands each size to a default text style that carries its own
// `lineHeight` (and `-0.025em` only from 4xl up), and a variant beats `base` —
// so the rhythm is restated per size, not just once in `base`.
const headingRhythm = { lineHeight: "1.2", letterSpacing: "-0.02em" } as const;

export const headingRecipe = defineRecipe({
  base: {
    fontFamily: "heading",
    fontWeight: "500",
    ...headingRhythm,
  },
  variants: {
    size: {
      xs: { textStyle: "xs", ...headingRhythm },
      sm: { textStyle: "sm", ...headingRhythm },
      md: { textStyle: "md", ...headingRhythm },
      lg: { textStyle: "lg", ...headingRhythm },
      xl: { textStyle: "xl", ...headingRhythm },
      "2xl": { textStyle: "2xl", ...headingRhythm },
      "3xl": { textStyle: "3xl", lineHeight: "1.2", letterSpacing: "-0.025em" },
      "4xl": { textStyle: "4xl", lineHeight: "1.2", letterSpacing: "-0.025em" },
      "5xl": { textStyle: "5xl", lineHeight: "1.2", letterSpacing: "-0.025em" },
      "6xl": { textStyle: "6xl", lineHeight: "1.2", letterSpacing: "-0.025em" },
      "7xl": { textStyle: "7xl", lineHeight: "1.2", letterSpacing: "-0.025em" },
    },
  },
});
