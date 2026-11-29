import { useEffect, useState } from "react";
import { watchPointerActivity } from "./mascotGaze";

/*
 * When an idle mascot does something on its own: a random quirk every few
 * seconds, and a nap once the mouse and keyboard have rested `SLEEP_AFTER`
 * seconds — any move or key wakes it. The quirks themselves (their keyframes,
 * which parts move) belong to the character; this only decides which one plays.
 */

/** Seconds without a mouse move or a key press before the mascot dozes off. */
export const SLEEP_AFTER = 12;
/** Quiet time between two quirks, in seconds: a random pick inside this range. */
const QUIRK_GAP: [number, number] = [3.5, 7];

function reducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/**
 * A random quirk now and then, held for its duration; `null` between them.
 * `quirks` maps each quirk to its duration in seconds — a module constant.
 */
function useRandomQuirk<Q extends string>(enabled: boolean, quirks: Record<Q, number>): Q | null {
  const [quirk, setQuirk] = useState<Q | null>(null);
  useEffect(() => {
    if (!enabled || reducedMotion()) return;
    const names = Object.keys(quirks) as Q[];
    let timer = 0;
    let last: Q | null = null;
    const gap = () => (QUIRK_GAP[0] + Math.random() * (QUIRK_GAP[1] - QUIRK_GAP[0])) * 1000;
    const rest = () => {
      setQuirk(null);
      timer = window.setTimeout(play, gap());
    };
    const play = () => {
      // Never the same quirk twice in a row — it reads as a loop, not a mood.
      const options = names.length > 1 ? names.filter((q) => q !== last) : names;
      const next = options[Math.floor(Math.random() * options.length)];
      last = next;
      setQuirk(next);
      timer = window.setTimeout(rest, quirks[next] * 1000);
    };
    timer = window.setTimeout(play, gap());
    return () => {
      window.clearTimeout(timer);
      setQuirk(null);
    };
  }, [enabled, quirks]);
  return quirk;
}

/*
 * One nap clock for the whole page, however many mascots are mounted: every
 * mascot falls asleep — and wakes — together, off the gaze's single pointer
 * listener and one `keydown`: typing a password is not resting.
 */
const sleepers = new Set<(asleep: boolean) => void>();
let napTimer = 0;
let napping = false;
let unwatchActivity: (() => void) | undefined;

function setNapping(asleep: boolean) {
  if (napping === asleep) return;
  napping = asleep;
  sleepers.forEach((notify) => notify(asleep));
}
function restartNap() {
  setNapping(false);
  window.clearTimeout(napTimer);
  napTimer = window.setTimeout(() => setNapping(true), SLEEP_AFTER * 1000);
}

function watchNap(notify: (asleep: boolean) => void) {
  if (sleepers.size === 0) {
    const unwatchPointer = watchPointerActivity(restartNap);
    window.addEventListener("keydown", restartNap);
    unwatchActivity = () => {
      unwatchPointer();
      window.removeEventListener("keydown", restartNap);
    };
    restartNap();
  }
  sleepers.add(notify);
  notify(napping);
  return () => {
    sleepers.delete(notify);
    if (sleepers.size > 0) return;
    unwatchActivity?.();
    unwatchActivity = undefined;
    window.clearTimeout(napTimer);
    napping = false;
  };
}

/** True after `SLEEP_AFTER` seconds without a move or a key; either one wakes it. */
function useDozing(enabled: boolean): boolean {
  const [asleep, setAsleep] = useState(false);
  useEffect(() => {
    if (!enabled || reducedMotion()) return;
    const unwatch = watchNap(setAsleep);
    return () => {
      unwatch();
      setAsleep(false);
    };
  }, [enabled]);
  return asleep;
}

/**
 * Which quirk plays now. `quirk` is `auto` (random while idle, asleep when the
 * mouse and keyboard rest), a quirk name to loop it (the Style guide), or `none`.
 */
export function useIdleQuirk<Q extends string>({
  enabled,
  quirk,
  quirks,
}: {
  /** Animated and idle — quirks never interrupt a state. */
  enabled: boolean;
  quirk: Q | "sleepy" | "auto" | "none";
  quirks: Record<Q, number>;
}): Q | "sleepy" | null {
  const auto = enabled && quirk === "auto";
  const asleep = useDozing(auto);
  const random = useRandomQuirk(auto && !asleep, quirks);
  if (!enabled || quirk === "none") return null;
  if (quirk !== "auto") return quirk;
  return asleep ? "sleepy" : random;
}
