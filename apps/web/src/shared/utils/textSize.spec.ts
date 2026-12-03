import { afterEach, describe, expect, it } from "vitest";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";
import { applyTextSize, readTextSize, saveTextSize } from "./textSize";

describe("textSize", () => {
  afterEach(() => {
    localStorage.clear();
    document.documentElement.style.removeProperty("font-size");
  });

  it("reads md when nothing (or something unknown) is stored", () => {
    expect(readTextSize()).toBe("md");
    localStorage.setItem(STORAGE_KEYS.textSize, "huge");
    expect(readTextSize()).toBe("md");
  });

  it("scales the root font size and puts it back for md", () => {
    applyTextSize("lg");
    expect(document.documentElement.style.fontSize).toBe("110%");
    applyTextSize("sm");
    expect(document.documentElement.style.fontSize).toBe("90%");
    applyTextSize("md");
    expect(document.documentElement.style.fontSize).toBe("");
  });

  it("keeps the choice for the next visit and applies it", () => {
    saveTextSize("lg");
    expect(readTextSize()).toBe("lg");
    expect(document.documentElement.style.fontSize).toBe("110%");

    saveTextSize("md");
    expect(localStorage.getItem(STORAGE_KEYS.textSize)).toBeNull();
    expect(document.documentElement.style.fontSize).toBe("");
  });
});
