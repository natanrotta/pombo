import type { ReactNode } from "react";
import { act } from "@testing-library/react";
import type { LiveEventDTO } from "@pingo/shared-types";
import {
  LiveEventsContext,
  type LiveEvents,
  type LiveEventsListener,
} from "@/shared/contexts/liveEventsContext";

/**
 * A live stream a test drives by hand: `emit` an event, `resync`, `down`.
 * `Provider` goes around what listens.
 */
export function fakeLiveEvents() {
  const listeners = new Set<LiveEventsListener>();
  const value: LiveEvents = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const each = (run: (listener: LiveEventsListener) => void) =>
    act(() => {
      for (const listener of [...listeners]) run(listener);
    });

  return {
    listeners,
    Provider: ({ children }: { children: ReactNode }) => (
      <LiveEventsContext.Provider value={value}>
        {children}
      </LiveEventsContext.Provider>
    ),
    emit: (event: Partial<LiveEventDTO> & Pick<LiveEventDTO, "type">) =>
      each((listener) =>
        listener.onEvent?.({
          deviceId: "d1",
          chatId: null,
          messageId: null,
          ...event,
        }),
      ),
    resync: () => each((listener) => listener.onResync?.()),
    down: () => each((listener) => listener.onDown?.()),
  };
}
