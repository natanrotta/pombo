/** The message still has to reach Meta, whose clock is not ours. */
const MARGIN_MS = 60_000;

/**
 * Meta's 24 h window: while it is open, anything can be sent, and outside of it
 * only a template. Nothing ever closes it: it is open while its end is ahead.
 */
export const hasWindow = (closesAt: Date | null, now: Date): boolean =>
  closesAt !== null && closesAt.getTime() - now.getTime() > MARGIN_MS;
