import { useEffect, useReducer } from "react";

const MINUTE_MS = 60_000;
const EXPIRING_MS = 60 * MINUTE_MS;

export interface MessagingWindow {
  /** `never`: the person never wrote. */
  state: "open" | "closed" | "never";
  /** Whole minutes left; 0 is less than one. */
  minutesLeft: number;
  /** Less than one hour left. */
  isExpiring: boolean;
}

/**
 * The 24 h window of an official chat, in which anything can be sent. It has a
 * timer of its own, so it counts down and closes on time with no request, and
 * it opens again with a later `closesAt`. Every render reads the clock, so a
 * timer that was late (a computer that slept) only delays the next render.
 *
 * @param clockOffset how much the server's clock is ahead of this one
 */
export function useMessagingWindow(
  closesAt: string | null,
  clockOffset: number,
): MessagingWindow {
  const [tick, renderAgain] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    if (closesAt === null) return;
    const left = Date.parse(closesAt) - (Date.now() + clockOffset);
    if (left <= 0) return;
    // Right after the number of minutes changes. The last one is the closing.
    const timer = setTimeout(renderAgain, (left % MINUTE_MS) + 1);
    return () => clearTimeout(timer);
  }, [closesAt, clockOffset, tick]);

  if (closesAt === null) {
    return { state: "never", minutesLeft: 0, isExpiring: false };
  }
  const left = Date.parse(closesAt) - (Date.now() + clockOffset);
  return {
    state: left > 0 ? "open" : "closed",
    minutesLeft: Math.max(0, Math.floor(left / MINUTE_MS)),
    isExpiring: left > 0 && left < EXPIRING_MS,
  };
}
