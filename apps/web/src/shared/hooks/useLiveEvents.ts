import { useContext, useEffect, useRef } from "react";
import {
  LiveEventsContext,
  type LiveEventsListener,
} from "@/shared/contexts/liveEventsContext";

/**
 * Listens to the live stream while the component is mounted. The handlers may
 * change on every render: the newest ones are called.
 */
export function useLiveEvents(listener: LiveEventsListener, enabled = true) {
  const { subscribe } = useContext(LiveEventsContext);
  const latest = useRef(listener);
  latest.current = listener;

  useEffect(() => {
    if (!enabled) return;
    return subscribe({
      onEvent: (event) => latest.current.onEvent?.(event),
      onResync: () => latest.current.onResync?.(),
      onDown: () => latest.current.onDown?.(),
    });
  }, [subscribe, enabled]);
}
