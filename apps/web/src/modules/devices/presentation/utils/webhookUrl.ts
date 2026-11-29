/** For a form field: empty is valid, because it clears the URL. */
export const validateWebhookUrl = (value: string): string | null =>
  value === "" || /^https?:\/\//i.test(value.trim()) ? null : "invalid_url";

/** An empty field clears the URL. */
export const toWebhookUrl = (value: string): string | null =>
  value.trim() || null;
