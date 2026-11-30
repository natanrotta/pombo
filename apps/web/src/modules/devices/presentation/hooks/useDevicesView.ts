import { useCallback, useState } from "react";
import type { ListView } from "@/shared/components/ui/ViewToggle";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";

/** Cards or rows — a browser preference, remembered across visits. */
export function useDevicesView(): [ListView, (view: ListView) => void] {
  const [view, setView] = useState<ListView>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.devicesView) === "list"
        ? "list"
        : "grid";
    } catch {
      // Private mode / blocked storage: fall back to the default.
      return "grid";
    }
  });

  const persist = useCallback((next: ListView) => {
    setView(next);
    try {
      localStorage.setItem(STORAGE_KEYS.devicesView, next);
    } catch {
      // The preference simply won't survive a reload.
    }
  }, []);

  return [view, persist];
}
