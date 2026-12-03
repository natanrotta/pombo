import { useEffect, useRef } from "react";

/** Focus and visibility come together when a tab is switched back to: one
 *  call for both. */
const COALESCE_MS = 500;

/**
 * Calls `onReturn` when the user comes back to the page: the window gets the
 * focus, or the tab becomes visible again. What the page shows may have been
 * missed meanwhile (a sleeping laptop, a stream that died quietly).
 */
export function usePageReturn(onReturn: () => void, enabled = true) {
  const latest = useRef(onReturn);
  useEffect(() => {
    latest.current = onReturn;
  }, [onReturn]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        latest.current();
      }, COALESCE_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") schedule();
    };
    window.addEventListener("focus", schedule);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", schedule);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]);
}
