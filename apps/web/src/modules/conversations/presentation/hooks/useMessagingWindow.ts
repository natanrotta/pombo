import { useEffect, useReducer } from "react";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** How long the window lasts after the person's last message. */
export const WINDOW_MS = 24 * HOUR_MS;
/** Under this, the window is about to close (red). */
const EXPIRING_MS = 2 * HOUR_MS;
/** Under this, the window is running out (violet). */
const ENDING_MS = 8 * HOUR_MS;

/**
 * The four bands of the prototype's window indicator:
 * - `open`: 8 h or more left (green);
 * - `ending`: under 8 h (violet: attention, never yellow);
 * - `expiring`: under 2 h (red);
 * - `closed`: it closed, or the person never wrote (gray).
 */
export type WindowBand = "open" | "ending" | "expiring" | "closed";

export interface MessagingWindow {
  /** `never`: the person never wrote. */
  state: "open" | "closed" | "never";
  band: WindowBand;
  /** Whole minutes left; 0 is less than one. */
  minutesLeft: number;
  /** How much of the 24 h is left, from 0 to 1. */
  fraction: number;
}

const bandOf = (left: number): WindowBand => {
  if (left <= 0) return "closed";
  if (left < EXPIRING_MS) return "expiring";
  return left < ENDING_MS ? "ending" : "open";
};

/**
 * The 24 h window of an official or Instagram chat, in which anything can be
 * sent. It has a timer of its own, so it counts down, changes band and closes
 * on time with no request, and it opens again with a later `closesAt`. Every
 * render reads the clock, so a timer that was late (a computer that slept)
 * only delays the next render.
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
    return { state: "never", band: "closed", minutesLeft: 0, fraction: 0 };
  }
  const left = Date.parse(closesAt) - (Date.now() + clockOffset);
  return {
    state: left > 0 ? "open" : "closed",
    band: bandOf(left),
    minutesLeft: Math.max(0, Math.floor(left / MINUTE_MS)),
    fraction: Math.min(1, Math.max(0, left / WINDOW_MS)),
  };
}
