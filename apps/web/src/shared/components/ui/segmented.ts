/**
 * The look of every segmented control (`.seg`): a gray track with a 2px
 * gutter, and the panel-colored chip, ringed by a hairline, under the active
 * option. `SegmentedControl`, `ColorModeToggle` and `LanguageSelector` all
 * wear it.
 */
export const segmentedTrack = {
  display: "inline-flex",
  gap: "2px",
  p: "2px",
  bg: "bg.hover",
  borderRadius: "9px",
  flexShrink: 0,
} as const;

export function segmentedItem(isActive: boolean) {
  return {
    h: "26px",
    px: "2.5",
    borderRadius: "7px",
    cursor: "pointer",
    fontSize: "xs",
    fontWeight: "500",
    whiteSpace: "nowrap",
    color: isActive ? "text.primary" : "text.muted",
    bg: isActive ? "bg.surface" : "transparent",
    boxShadow: isActive ? "shadow.segment" : "none",
    transition:
      "background-color 150ms ease, color 150ms ease, box-shadow 150ms ease",
    _hover: { color: "text.primary" },
    _focusVisible: {
      outline: "2px solid",
      outlineColor: "border.brand",
      outlineOffset: "1px",
    },
  } as const;
}

/** The grid of choices (`.tyg`): three tiles a row, for a choice among many
 *  that each have an icon (the kinds of message of the Sandbox). */
export const segmentedGrid = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "1.5",
} as const;

/** One tile of the grid (`.tyb`): a hairline edge, the panel color, and the
 *  primary ink under the chosen one. */
export function segmentedTile(isActive: boolean) {
  return {
    h: "34px",
    px: "2.5",
    gap: "7px",
    justifyContent: "flex-start",
    borderRadius: "9px",
    borderWidth: "1px",
    borderColor: isActive ? "bg.brand.solid" : "border.default",
    bg: isActive ? "bg.brand.solid" : "bg.surface",
    color: isActive ? "text.onBrand" : "text.secondary",
    boxShadow: isActive ? "shadow.solid" : "none",
    cursor: "pointer",
    fontSize: "sm",
    fontWeight: "500",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    transition:
      "background-color 150ms ease, color 150ms ease, border-color 150ms ease, box-shadow 150ms ease",
    "& > span[data-icon]": {
      color: isActive ? "text.onBrand" : "text.muted",
    },
    _hover: isActive
      ? {}
      : { color: "text.primary", borderColor: "border.strong" },
    _focusVisible: {
      outline: "2px solid",
      outlineColor: "border.brand",
      outlineOffset: "1px",
    },
  } as const;
}

/** The grid of option cards (`.ocard`): three a row from a tablet up. */
export const segmentedCardGrid = {
  display: "grid",
  gridTemplateColumns: {
    base: "minmax(0, 1fr)",
    md: "repeat(3, minmax(0, 1fr))",
  },
  gap: "3",
} as const;

/** One option card (`.ocard`): a hairline edge on the panel color; the chosen
 *  one is ringed in ink. */
export function segmentedCard(isActive: boolean) {
  return {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    minW: "0",
    borderRadius: "xl",
    borderWidth: "1px",
    borderColor: isActive ? "border.brand" : "border.default",
    bg: "bg.surface",
    boxShadow: isActive ? "0 0 0 1px {colors.border.brand}" : "none",
    cursor: "pointer",
    transition: "border-color 150ms ease, box-shadow 150ms ease",
    _hover: isActive ? {} : { borderColor: "border.strong" },
    _focusVisible: {
      outline: "2px solid",
      outlineColor: "border.focus",
      outlineOffset: "2px",
    },
  } as const;
}
