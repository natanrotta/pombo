import { describe, expect, it } from "vitest";
import { system } from "@/app/theme";

/**
 * Guards the cursor contract: every clickable control shows the hand and a
 * disabled one shows `not-allowed`, from one zero-specificity base rule. It
 * reads the generated system, because jsdom does not resolve the class rules.
 */
const GLOBAL_CSS = system.getGlobalCss() as Record<string, unknown>;
const BASE_LAYER = GLOBAL_CSS["@layer base"] as Record<
  string,
  Record<string, unknown>
>;

// Chakra keys every global rule with a leading `&`; read the selector after it.
const selectors = Object.keys(BASE_LAYER);
const bare = (s: string) => s.replace(/^&/, "");
const pointerSelector = selectors.find(
  (s) => bare(s).startsWith(":where(button") && !s.includes(":disabled"),
);
const disabledSelector = selectors.find(
  (s) => bare(s).startsWith(":where(button") && s.includes(":disabled"),
);

describe("interaction contract", () => {
  it("shows the pointer on buttons, links and the clickable ARIA roles", () => {
    expect(pointerSelector).toBeDefined();
    expect(BASE_LAYER[pointerSelector!]).toEqual({ cursor: "pointer" });
    for (const target of [
      "button",
      "a[href]",
      "[role='button']",
      "[role='tab']",
      "[role='menuitem']",
      "[role='option']",
      "[role='switch']",
      "[role='checkbox']",
    ]) {
      expect(pointerSelector).toContain(target);
    }
  });

  it("shows not-allowed on a disabled control", () => {
    expect(disabledSelector).toBeDefined();
    expect(BASE_LAYER[disabledSelector!]).toEqual({ cursor: "not-allowed" });
    expect(disabledSelector).toContain("[aria-disabled='true']");
    expect(disabledSelector).toContain("[data-disabled]");
  });

  it("keeps zero specificity so a recipe or call-site cursor still wins", () => {
    expect(bare(pointerSelector!).startsWith(":where(")).toBe(true);
    expect(bare(disabledSelector!)).toMatch(/^:where\(.*\):where\(/);
  });
});
