/** From this width up the rail sits beside the panel; below it, the bottom
 *  navigation takes its place. */
export const WIDE_SHELL_QUERY = "(min-width: 900px)";

/** The rail beside the content panel. */
export const RAIL_WIDTH = "76px";

/** The page gutter inside the content panel, and its negative: what a band
 *  that bleeds to the panel's edges uses (`PageHeader`). */
export const PAGE_GUTTER_X = { base: 4, md: 6 } as const;
export const PAGE_GUTTER_X_BLEED = { base: -4, md: -6 } as const;
export const PAGE_GUTTER_TOP = { base: 4, md: 5 } as const;
export const PAGE_GUTTER_TOP_BLEED = { base: -4, md: -5 } as const;
