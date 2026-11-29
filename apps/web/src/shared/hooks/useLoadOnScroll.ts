import { useEffect, useRef, type RefObject } from "react";

interface UseLoadOnScrollOptions {
  /** What scrolls. */
  scrollRef: RefObject<HTMLElement | null>;
  /** Turn it off while a page loads, after an error and at the end. Turning it
   *  on again checks the position again: one page may not fill the screen. */
  enabled: boolean;
  /** Must be stable. */
  onLoad: () => void;
}

/** Infinite scroll to the top: calls `onLoad` when the element that gets the
 *  returned ref is about to show up. */
export function useLoadOnScroll<T extends HTMLElement>({
  scrollRef,
  enabled,
  onLoad,
}: UseLoadOnScrollOptions): RefObject<T | null> {
  const targetRef = useRef<T>(null);

  useEffect(() => {
    const target = targetRef.current;
    if (!enabled || !target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoad();
      },
      { root: scrollRef.current, rootMargin: "80px 0px 0px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [enabled, onLoad, scrollRef]);

  return targetRef;
}
