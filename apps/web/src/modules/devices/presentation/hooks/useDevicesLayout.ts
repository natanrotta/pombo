import { useCallback, useState } from "react";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";

/** The devices in one list, or grouped by type. */
export type DevicesLayout = "list" | "grouped";

/** A browser preference, remembered across visits. Any other stored value
 *  (the old cards or rows) reads as the plain list. */
export function useDevicesLayout(): [
  DevicesLayout,
  (layout: DevicesLayout) => void,
] {
  const [layout, setLayout] = useState<DevicesLayout>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.devicesView) === "grouped"
        ? "grouped"
        : "list";
    } catch {
      // Private mode / blocked storage: fall back to the default.
      return "list";
    }
  });

  const persist = useCallback((next: DevicesLayout) => {
    setLayout(next);
    try {
      localStorage.setItem(STORAGE_KEYS.devicesView, next);
    } catch {
      // The preference simply won't survive a reload.
    }
  }, []);

  return [layout, persist];
}
