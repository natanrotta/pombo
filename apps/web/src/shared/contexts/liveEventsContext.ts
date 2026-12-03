import { createContext } from "react";
import {
  LIVE_EVENT_TYPES,
  type LiveEventDTO,
  type LiveEventType,
} from "@pingo/shared-types";

/** What a screen hears from the live stream. */
export interface LiveEventsListener {
  /** Something changed: the event names it by ids only. */
  onEvent?: (event: LiveEventDTO) => void;
  /** Events may have been missed (the stream came back, the server said so,
   *  or it has been down a while — then every 30 s until it is back): read
   *  again what is on screen. */
  onResync?: () => void;
  /** The stream dropped (or went silent) and waits to open again: once per
   *  outage. */
  onDown?: () => void;
}

export interface LiveEvents {
  /** Returns how to stop listening. */
  subscribe: (listener: LiveEventsListener) => () => void;
}

/** No provider (signed out, a test): nothing is ever heard. */
export const LiveEventsContext = createContext<LiveEvents>({
  subscribe: () => () => undefined,
});

const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

/** What the server sent, when it is an event this build knows. */
export function readLiveEvent(data: unknown): LiveEventDTO | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, deviceId, chatId, messageId } = data as Record<string, unknown>;
  if (
    !(LIVE_EVENT_TYPES as readonly unknown[]).includes(type) ||
    !isId(deviceId)
  ) {
    return null;
  }
  return {
    type: type as LiveEventType,
    deviceId,
    chatId: isId(chatId) ? chatId : null,
    messageId: isId(messageId) ? messageId : null,
  };
}
