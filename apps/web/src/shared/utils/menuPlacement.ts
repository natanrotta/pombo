/** Where a row's action menu opens: below the button, or above it. */
export type RowMenuPlacement = "bottom-end" | "top-end";

/**
 * The last two rows of a list with more than two open their menu upward, so
 * it never runs past the bottom of the table that scrolls them. Decided by
 * the position, not by measuring: the same row always opens the same way.
 */
export function rowMenuPlacement(
  index: number,
  count: number,
): RowMenuPlacement {
  return count > 2 && index >= count - 2 ? "top-end" : "bottom-end";
}
