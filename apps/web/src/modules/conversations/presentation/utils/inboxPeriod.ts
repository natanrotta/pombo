import { dayOf, dayRangeOf, startOfDay } from "@/shared/utils/dayRange";

/** The date filters of the inbox, on the date of each chat's last message. */
export const INBOX_PERIODS = ["today", "7d", "30d", "custom"] as const;
export type InboxPeriod = (typeof INBOX_PERIODS)[number];

/** How many days each preset reaches back, today included. */
const PRESET_DAYS: Record<Exclude<InboxPeriod, "custom">, number> = {
  today: 1,
  "7d": 7,
  "30d": 30,
};

export const isInboxPeriod = (value: string | null): value is InboxPeriod =>
  (INBOX_PERIODS as readonly (string | null)[]).includes(value);

/**
 * The instants the API filters by, with the browser's own midnight: "today"
 * starts when the attendant's day did. A preset has no end (a message that
 * arrives now still belongs to it); a custom range takes both days whole, and
 * either may be missing.
 */
export function rangeOf(
  period: InboxPeriod | null,
  from: string | null,
  to: string | null,
  now: Date,
): { from: string | null; to: string | null } {
  if (period === null) return { from: null, to: null };
  if (period === "custom") {
    return dayRangeOf(from, to);
  }
  const start = startOfDay(dayOf(now));
  start.setDate(start.getDate() - (PRESET_DAYS[period] - 1));
  return { from: start.toISOString(), to: null };
}
