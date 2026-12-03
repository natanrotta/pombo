/** The date filters of the inbox, on the date of each chat's last message. */
export const INBOX_PERIODS = ["today", "7d", "30d", "custom"] as const;
export type InboxPeriod = (typeof INBOX_PERIODS)[number];

/** How many days each preset reaches back, today included. */
const PRESET_DAYS: Record<Exclude<InboxPeriod, "custom">, number> = {
  today: 1,
  "7d": 7,
  "30d": 30,
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const isInboxPeriod = (value: string | null): value is InboxPeriod =>
  (INBOX_PERIODS as readonly (string | null)[]).includes(value);

/** A day as `<input type="date">` writes it (`YYYY-MM-DD`), or null. */
export function parseDay(value: string | null): string | null {
  if (!value || !DAY.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const date = new Date(year, month - 1, day);
  // "2026-02-31" is no day.
  return date.getMonth() === month - 1 && date.getDate() === day
    ? value
    : null;
}

/** `YYYY-MM-DD` of a moment, in the browser's time zone. */
export function dayOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const startOf = (day: string): Date => {
  const [year, month, date] = day.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return new Date(year, month - 1, date);
};

const endOf = (day: string): Date => {
  const end = startOf(day);
  end.setDate(end.getDate() + 1);
  return new Date(end.getTime() - 1);
};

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
    // Typed the wrong way round: the same days.
    const [first, last] = from && to && from > to ? [to, from] : [from, to];
    return {
      from: first ? startOf(first).toISOString() : null,
      to: last ? endOf(last).toISOString() : null,
    };
  }
  const start = startOf(dayOf(now));
  start.setDate(start.getDate() - (PRESET_DAYS[period] - 1));
  return { from: start.toISOString(), to: null };
}
