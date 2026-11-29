import {
  formatCreatedDate,
  formatLongDate,
  formatShortDate,
  formatTime,
} from "@/shared/utils/date";

type Translate = (key: string) => string;

const DAY_MS = 24 * 60 * 60 * 1000;
const startOfDay = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** The same for two moments of the same day, where the user is. */
export const dayKey = (date: string): number => startOfDay(new Date(date));

/** Rounded, because a day can have 23 or 25 hours. */
const daysAgo = (date: string, now: Date): number =>
  Math.round((startOfDay(now) - dayKey(date)) / DAY_MS);

function recentDay(date: string, t: Translate, now: Date): string | null {
  const days = daysAgo(date, now);
  if (days === 1) return t("day.yesterday");
  return days > 1 && days < 7
    ? formatCreatedDate(date, { weekday: "long" })
    : null;
}

/** Between two days of a conversation: "Today", "Yesterday", "Monday", a date. */
export const dayLabel = (date: string, t: Translate, now: Date): string =>
  daysAgo(date, now) === 0
    ? t("day.today")
    : (recentDay(date, t, now) ?? formatLongDate(date));

/** In the chat list: the time, "Yesterday", "Monday" or a short date. */
export const listDate = (date: string, t: Translate, now: Date): string =>
  daysAgo(date, now) === 0
    ? formatTime(date)
    : (recentDay(date, t, now) ?? formatShortDate(date));
