/**
 * The look of every segmented control (view, theme and language switches): a
 * white track with a hairline edge, and a gray chip under the active option.
 */
export const segmentedTrack = {
  gap: "2px",
  p: "2px",
  bg: "bg.surface",
  borderWidth: "1px",
  borderColor: "border.subtle",
  borderRadius: "lg",
  flexShrink: 0,
} as const;

export function segmentedItem(isActive: boolean) {
  return {
    h: "28px",
    borderRadius: "md",
    cursor: "pointer",
    color: isActive ? "text.primary" : "text.muted",
    bg: isActive ? "bg.hover" : "transparent",
    transition: "background-color 150ms ease, color 150ms ease",
    _hover: { color: "text.primary" },
    _focusVisible: {
      outline: "2px solid",
      outlineColor: "border.focus",
      outlineOffset: "1px",
    },
  } as const;
}
