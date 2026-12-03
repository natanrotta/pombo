import { useCallback, type KeyboardEvent } from "react";

const KEYS = {
  vertical: { previous: "ArrowUp", next: "ArrowDown" },
  horizontal: { previous: "ArrowLeft", next: "ArrowRight" },
} as const;

/**
 * Moves the focus between the links inside the element that gets the handler:
 * the arrows of the orientation step (and wrap), Home and End jump to the ends.
 * Tab still visits every link, so nothing is hidden from it. A key held with a
 * modifier is left to the browser (Alt+Left is Back).
 */
export function useArrowKeyFocus(orientation: keyof typeof KEYS) {
  return useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      const { previous, next } = KEYS[orientation];
      if (![previous, next, "Home", "End"].includes(event.key)) return;
      const links = Array.from(
        event.currentTarget.querySelectorAll<HTMLElement>("a[href]"),
      );
      const index = links.indexOf(document.activeElement as HTMLElement);
      if (index < 0) return;
      event.preventDefault();
      const last = links.length - 1;
      const target =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? last
            : event.key === next
              ? (index + 1) % links.length
              : (index - 1 + links.length) % links.length;
      links[target]?.focus();
    },
    [orientation],
  );
}
