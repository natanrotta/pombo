/** The desktop icon rail, and the labelled drawer that replaces it on phones. */
export const RAIL_WIDTH = "60px";
export const DRAWER_WIDTH = "248px";

/** Gap between the window edge and the glass frame (desktop). */
export const FRAME_INSET = "12px";

/** The page gutter inside the content panel, and its negative: what a band
 *  that bleeds to the panel's edges uses (`PageHeader`). */
export const PAGE_GUTTER_X = { base: 4, md: 6 } as const;
export const PAGE_GUTTER_X_BLEED = { base: -4, md: -6 } as const;
export const PAGE_GUTTER_TOP = { base: 4, md: 6 } as const;
export const PAGE_GUTTER_TOP_BLEED = { base: -4, md: -6 } as const;
