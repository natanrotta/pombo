/** Days as `<input type="date">` and the date picker write them (`YYYY-MM-DD`),
 *  in the browser's time zone, and the instants an API filters by. */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real day (`YYYY-MM-DD`), or null. */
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

/** The browser's midnight that starts a day. */
export function startOfDay(day: string): Date {
  const [year, month, date] = day.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return new Date(year, month - 1, date);
}

/** The last millisecond of a day, in the browser's time zone. */
export function endOfDay(day: string): Date {
  const end = startOfDay(day);
  end.setDate(end.getDate() + 1);
  return new Date(end.getTime() - 1);
}

/**
 * Two days taken whole, as instants with the browser's own midnight: either
 * may be missing (that end is open), and typed the wrong way round they are
 * the same days.
 */
export function dayRangeOf(
  from: string | null,
  to: string | null,
): { from: string | null; to: string | null } {
  const [first, last] = from && to && from > to ? [to, from] : [from, to];
  return {
    from: first ? startOfDay(first).toISOString() : null,
    to: last ? endOfDay(last).toISOString() : null,
  };
}
