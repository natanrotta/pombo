import { isAllowedWebhookPort } from "@pingo/shared-types";

/** An https address on an allowed port, as the API takes it. */
const isHttpsUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname !== "" &&
      isAllowedWebhookPort(url)
    );
  } catch {
    return false;
  }
};

/** For a form field: empty is valid, because it clears the URL. */
export const validateWebhookUrl = (value = ""): string | null =>
  value.trim() === "" || isHttpsUrl(value.trim()) ? null : "invalid_url";

/** An empty field clears the URL. */
export const toWebhookUrl = (value: string): string | null =>
  value.trim() || null;

/** A test goes to the SAVED URL, so the field must hold it, unchanged. */
export const isTestable = (draft: string, saved: string | null): boolean =>
  saved !== null && draft.trim() === saved && isHttpsUrl(saved);
