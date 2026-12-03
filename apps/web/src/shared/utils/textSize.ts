import { STORAGE_KEYS } from "@/shared/constants/storageKeys";

export const TEXT_SIZES = ["sm", "md", "lg"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** The root font size of each step. Every rem of the theme (text, spacing,
 *  sizes) follows it; the shell is sized by the viewport, so it still fits the
 *  screen and the page never scrolls. */
const ROOT_FONT_SIZE: Record<TextSize, string | null> = {
  sm: "90%",
  md: null,
  lg: "110%",
};

const isTextSize = (value: unknown): value is TextSize =>
  TEXT_SIZES.includes(value as TextSize);

/** The size this browser chose, `md` when none (or an unknown value). */
export function readTextSize(): TextSize {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.textSize);
    return isTextSize(stored) ? stored : "md";
  } catch {
    return "md";
  }
}

export function applyTextSize(size: TextSize): void {
  const fontSize = ROOT_FONT_SIZE[size];
  const root = document.documentElement.style;
  if (fontSize) root.fontSize = fontSize;
  else root.removeProperty("font-size");
}

/** Applies the size and keeps it for the next visit of this browser. */
export function saveTextSize(size: TextSize): void {
  applyTextSize(size);
  try {
    if (size === "md") localStorage.removeItem(STORAGE_KEYS.textSize);
    else localStorage.setItem(STORAGE_KEYS.textSize, size);
  } catch {
    // Storage refused (private mode): the size still holds until a reload.
  }
}
