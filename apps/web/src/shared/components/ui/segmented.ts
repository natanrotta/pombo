/**
 * The look of every segmented control (`.seg`): a gray track with a 2px
 * gutter, and the panel-colored chip, ringed by a hairline, under the active
 * option. `SegmentedControl`, `ViewToggle`, `ColorModeToggle` and
 * `LanguageSelector` all wear it.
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
