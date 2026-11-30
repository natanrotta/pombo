import { useEffect, type RefObject } from "react";

/*
 * The gaze every mascot shares: the eyes follow the cursor, the face follows
 * the eyes at a fraction of their travel (the parallax is the depth).
 *
 * One `pointermove` listener for the whole page, however many mascots are
 * mounted: each one subscribes, and a single animation frame per pointer move
 * fans the latest position out to all of them.
 *
 * Subscribers measure first and return the write to apply. Every rect is read
 * before any transform is written, so N mascots cost one layout per frame
 * instead of N.
 */
type Pointer = { x: number; y: number } | null;
type Measure = (pointer: Pointer) => (() => void) | undefined;
const subscribers = new Set<Measure>();
/** Told of every pointer move — the nap timer listens here, not on its own. */
const movers = new Set<() => void>();
let pointer: Pointer = null;
let frame = 0;

function flush() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const writes = Array.from(subscribers, (measure) => measure(pointer));
    writes.forEach((write) => write?.());
  });
}
function onPointerMove(event: PointerEvent) {
  pointer = { x: event.clientX, y: event.clientY };
  movers.forEach((moved) => moved());
  if (subscribers.size > 0) flush();
}
/** No `relatedTarget` means the pointer left the window — the eyes come home. */
function onPointerOut(event: PointerEvent) {
  if (event.relatedTarget) return;
  pointer = null;
  flush();
}

function listen() {
  if (subscribers.size + movers.size > 0) return;
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerout", onPointerOut);
}
function unlisten() {
  if (subscribers.size + movers.size > 0) return;
  window.removeEventListener("pointermove", onPointerMove);
  window.removeEventListener("pointerout", onPointerOut);
  cancelAnimationFrame(frame);
  frame = 0;
  // Nothing listens any more, so a later `pointerout` would be missed: the
  // next mascot to mount must not inherit a stale position.
  pointer = null;
}

function watchPointer(measure: Measure) {
  listen();
  subscribers.add(measure);
  measure(pointer)?.();
  return () => {
    subscribers.delete(measure);
    unlisten();
  };
}

/**
 * Calls `moved` on every pointer move, through the same single page listener
 * the gaze uses. Returns the unsubscribe.
 */
export function watchPointerActivity(moved: () => void) {
  listen();
  movers.add(moved);
  return () => {
    movers.delete(moved);
    unlisten();
  };
}

export interface MascotGaze {
  rootRef: RefObject<HTMLElement | null>;
  faceRef: RefObject<SVGGElement | null>;
  eyesRef: RefObject<SVGGElement | null>;
  animated: boolean;
  /** How far the eyes travel toward the cursor, in viewBox units. */
  reach: number;
  /** The share of the eyes' travel the face follows. */
  parallax: number;
  /** Pixels from the mascot at which the eyes are fully turned. */
  fullAt: number;
  /** Where the eyes sit, as a fraction of the mascot's height. */
  eyeLine: number;
}

export function useMascotGaze({
  rootRef,
  faceRef,
  eyesRef,
  animated,
  reach,
  parallax,
  fullAt,
  eyeLine,
}: MascotGaze) {
  useEffect(() => {
    if (!animated) return;

    const look = (dx: number, dy: number) => {
      if (!faceRef.current || !eyesRef.current) return;
      faceRef.current.style.transform = `translate(${dx * parallax}px, ${dy * parallax}px)`;
      eyesRef.current.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const measure: Measure = (target) => {
      const root = rootRef.current;
      if (!root) return undefined;
      let dx = 0;
      let dy = 0;
      if (target) {
        const box = root.getBoundingClientRect();
        const vx = target.x - (box.left + box.width / 2);
        const vy = target.y - (box.top + box.height * eyeLine);
        const distance = Math.hypot(vx, vy);
        if (distance > 0) {
          const travel = reach * Math.min(1, distance / fullAt);
          dx = (vx / distance) * travel;
          dy = (vy / distance) * travel * 0.8;
        }
      }
      return () => look(dx, dy);
    };

    // The OS setting can change while the page is open — follow it live, the
    // way the CSS media query does.
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let unwatch: (() => void) | undefined;
    const sync = () => {
      unwatch?.();
      unwatch = undefined;
      look(0, 0);
      if (!reducedMotion?.matches) unwatch = watchPointer(measure);
    };
    sync();
    reducedMotion?.addEventListener?.("change", sync);

    return () => {
      reducedMotion?.removeEventListener?.("change", sync);
      unwatch?.();
      // Freezing must leave the eyes centered, not wherever they last looked.
      look(0, 0);
    };
  }, [animated, rootRef, faceRef, eyesRef, reach, parallax, fullAt, eyeLine]);
}
