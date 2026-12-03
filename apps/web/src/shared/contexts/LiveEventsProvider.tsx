import { useEffect, useMemo, useRef, type PropsWithChildren } from "react";
import { LIVE_HEARTBEAT_MS } from "@pingo/shared-types";
import { openEventStream } from "@/core/http/eventStream";
import {
  LiveEventsContext,
  readLiveEvent,
  type LiveEvents,
  type LiveEventsListener,
} from "@/shared/contexts/liveEventsContext";

/** The dashboard's live stream (`GET /api/events/live`). */
export const LIVE_EVENTS_PATH = "/events/live";
/** Two heartbeats missed: the stream is dead even if it looks open. */
export const LIVE_STALE_AFTER_MS = 2 * LIVE_HEARTBEAT_MS;
/** How long the stream may be down before the screens read again by hand,
 *  and how often they do while it stays down. */
export const LIVE_FALLBACK_MS = 30_000;

/**
 * One live stream for the signed-in session, shared by every screen. Mounted
 * inside the protected layout: signing out unmounts it, which closes it.
 *
 * Listeners hear `onDown` once when the stream drops, and `onResync` whenever
 * events may have been missed: a reconnection (any `ready` after a drop, the
 * first one included), a `resync` from the server, and — the explicit fallback
 * — every `LIVE_FALLBACK_MS` while the stream stays down past that long.
 */
export function LiveEventsProvider({ children }: PropsWithChildren) {
  const listeners = useRef(new Set<LiveEventsListener>());

  useEffect(() => {
    const each = (run: (listener: LiveEventsListener) => void) => {
      for (const listener of [...listeners.current]) run(listener);
    };
    const resync = () => each((listener) => listener.onResync?.());

    let hasBeenReady = false;
    // A drop happened since the last `ready`: the stream does not replay.
    let hasMissed = false;
    let isDown = false;
    let fallback: ReturnType<typeof setTimeout> | undefined;

    const up = () => {
      if (!isDown) return;
      isDown = false;
      clearTimeout(fallback);
    };
    const pollWhileDown = () => {
      fallback = setTimeout(() => {
        resync();
        pollWhileDown();
      }, LIVE_FALLBACK_MS);
    };

    const close = openEventStream(
      LIVE_EVENTS_PATH,
      ["ready", "resync", "ping"],
      {
        onMessage: (data) => {
          up();
          const event = readLiveEvent(data);
          if (event) each((listener) => listener.onEvent?.(event));
        },
        onNamed: (name) => {
          up();
          if (name === "ready") {
            if (hasBeenReady || hasMissed) resync();
            hasBeenReady = true;
            hasMissed = false;
          } else if (name === "resync") {
            resync();
          }
        },
        onDown: () => {
          hasMissed = true;
          if (isDown) return;
          isDown = true;
          each((listener) => listener.onDown?.());
          pollWhileDown();
        },
      },
      { staleAfterMs: LIVE_STALE_AFTER_MS },
    );
    return () => {
      clearTimeout(fallback);
      close();
    };
  }, []);

  const value = useMemo<LiveEvents>(
    () => ({
      subscribe: (listener) => {
        listeners.current.add(listener);
        return () => {
          listeners.current.delete(listener);
        };
      },
    }),
    [],
  );

  return (
    <LiveEventsContext.Provider value={value}>
      {children}
    </LiveEventsContext.Provider>
  );
}
