import i18n from "@/shared/i18n";

export function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toLocaleDateString(i18n.language || "pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatDateTime(dateStr: string): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toLocaleDateString(i18n.language || "pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Only the time: "14:05". */
export function formatTime(dateStr: string): string {
  return new Date(dateStr).toLocaleTimeString(i18n.language || "pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Long-form date for billing/subscription surfaces ("05 de julho de 2026").
 * Returns "-" for null/empty so callers can render it directly.
 */
export function formatLongDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  return new Date(dateStr).toLocaleDateString(i18n.language || "pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

/**
 * Formats a "created at / updated at" timestamp for listing cards.
 * Reads the active i18n language so the same code renders pt-BR, en and es.
 * Use this instead of inline toLocaleDateString("pt-BR", ...) — hardcoded
 * locales drift from the user's language setting.
 */
export function formatCreatedDate(
  date: string | Date | null | undefined,
  options: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "short",
    year: "numeric",
  },
): string {
  if (!date) return "";
  const value = typeof date === "string" ? new Date(date) : date;
  return value.toLocaleDateString(i18n.language || "pt-BR", options);
}
