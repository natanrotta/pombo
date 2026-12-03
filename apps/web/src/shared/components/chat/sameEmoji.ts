const VARIATION_SELECTOR = new RegExp(String.fromCharCode(0xfe0f), "g");

/** The same emoji, with or without the variation selector ("❤" is "❤️"):
 *  a channel may store either. `null` and `""` are no emoji. */
export const sameEmoji = (a: string | null, b: string | null): boolean =>
  (a ?? "").replace(VARIATION_SELECTOR, "") ===
  (b ?? "").replace(VARIATION_SELECTOR, "");
