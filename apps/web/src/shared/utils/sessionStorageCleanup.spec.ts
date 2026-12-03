import { beforeEach, describe, expect, it } from "vitest";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";
import { clearSessionScopedStorage } from "./sessionStorageCleanup";

describe("clearSessionScopedStorage", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("removes session-scoped app keys from both storages", () => {
    localStorage.setItem(
      STORAGE_KEYS.sandboxRecentRecipients,
      '["5511999999999"]',
    );
    sessionStorage.setItem(STORAGE_KEYS.emailVerifyToken, "scoped-jwt");

    clearSessionScopedStorage();

    expect(
      localStorage.getItem(STORAGE_KEYS.sandboxRecentRecipients),
    ).toBeNull();
    expect(sessionStorage.getItem(STORAGE_KEYS.emailVerifyToken)).toBeNull();
  });

  it("keeps the device preferences (language, device list layout, text size)", () => {
    localStorage.setItem(STORAGE_KEYS.language, "en");
    localStorage.setItem(STORAGE_KEYS.devicesView, "list");
    localStorage.setItem(STORAGE_KEYS.textSize, "lg");

    clearSessionScopedStorage();

    expect(localStorage.getItem(STORAGE_KEYS.language)).toBe("en");
    expect(localStorage.getItem(STORAGE_KEYS.devicesView)).toBe("list");
    expect(localStorage.getItem(STORAGE_KEYS.textSize)).toBe("lg");
  });

  it("leaves keys outside the app prefix untouched", () => {
    localStorage.setItem("pingo-color-mode", "dark");
    localStorage.setItem("third-party", "x");

    clearSessionScopedStorage();

    expect(localStorage.getItem("pingo-color-mode")).toBe("dark");
    expect(localStorage.getItem("third-party")).toBe("x");
  });

  it("removes every matching key even when several are adjacent", () => {
    for (let i = 0; i < 5; i += 1)
      localStorage.setItem(`@pingo-web:tmp-${i}`, String(i));

    clearSessionScopedStorage();

    expect(localStorage.length).toBe(0);
  });
});
