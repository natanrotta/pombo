import { useState } from "react";
import type { MediaStatus } from "@pingo/shared-types";

/**
 * How the file of a message is doing on screen:
 * - `ready`: it can be drawn (it may still be loading);
 * - `preparing`: it did not load while Pingo was still copying it; the copy
 *   ends with a `media.updated`, whose new status tries it again (the reader
 *   can try before, in case that news never comes);
 * - `failed`: it did not load; the reader can try again;
 * - `unavailable`: the channel no longer has it, nothing to try.
 */
export type MediaLoadState = "ready" | "preparing" | "failed" | "unavailable";

/**
 * The state of a file that a `<img>`, `<video>` or `<audio>` loads. Its
 * element reports `onError`; `attempt` changes on every new try, so an
 * element kept on screen is keyed by it to load again. A new status from the
 * API (the file was stored, or is gone) or a new address tries again by
 * itself.
 */
export function useMediaLoad(
  src: string | undefined,
  status: MediaStatus | undefined,
) {
  const [attempt, setAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);
  const [seen, setSeen] = useState({ src, status });
  if (seen.src !== src || seen.status !== status) {
    setSeen({ src, status });
    if (failedAttempt === attempt) setAttempt(attempt + 1);
  }

  const isFailed = failedAttempt === attempt;
  const state: MediaLoadState =
    status === "unavailable"
      ? "unavailable"
      : !isFailed
        ? "ready"
        : status === "pending"
          ? "preparing"
          : "failed";

  return {
    state,
    attempt,
    onError: () => setFailedAttempt(attempt),
    retry: () => setAttempt((current) => current + 1),
  };
}
