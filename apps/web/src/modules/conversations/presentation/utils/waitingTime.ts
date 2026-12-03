type Translate = (key: string, options: { count: number }) => string;

const MINUTE_MS = 60_000;

/** How long a person has waited, short ("12 min", "3 h", "2 d"), counted by
 *  the server's clock (`now`). Never less than a minute: a wait has begun. */
export function waitingTime(since: string, now: number, t: Translate): string {
  const minutes = Math.max(
    1,
    Math.floor((now - Date.parse(since)) / MINUTE_MS),
  );
  if (minutes < 60) return t("waiting.minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("waiting.hours", { count: hours });
  return t("waiting.days", { count: Math.floor(hours / 24) });
}
