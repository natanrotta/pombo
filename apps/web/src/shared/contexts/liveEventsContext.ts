import { createContext } from "react";
import {
  HISTORY_SYNC_STATUSES,
  LIVE_EVENT_TYPES,
  type HistorySyncProgressDTO,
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

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** The numbers of an import, which `history_sync.progress` must carry. */
function readHistorySync(value: unknown): HistorySyncProgressDTO | null {
  if (typeof value !== "object" || value === null) return null;
  const { id, status, done, total, errorCode } = value as Record<
    string,
    unknown
  >;
  if (
    !isId(id) ||
    !(HISTORY_SYNC_STATUSES as readonly unknown[]).includes(status) ||
    !isCount(done) ||
    !isCount(total)
  ) {
    return null;
  }
  return {
    id,
    status: status as HistorySyncProgressDTO["status"],
    done,
    total,
    errorCode: isId(errorCode) ? errorCode : null,
  };
}

/** What the server sent, when it is an event this build knows. */
export function readLiveEvent(data: unknown): LiveEventDTO | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, deviceId, chatId, messageId, direction, historySync } =
    data as Record<string, unknown>;
  if (
    !(LIVE_EVENT_TYPES as readonly unknown[]).includes(type) ||
    !isId(deviceId)
  ) {
    return null;
  }
  const event: LiveEventDTO = {
    type: type as LiveEventType,
    deviceId,
    chatId: isId(chatId) ? chatId : null,
    messageId: isId(messageId) ? messageId : null,
  };
  if (
    type === "message.created" &&
    (direction === "inbound" || direction === "outbound")
  ) {
    event.direction = direction;
  }
  if (type === "history_sync.progress") {
    const progress = readHistorySync(historySync);
    if (!progress) return null;
    event.historySync = progress;
  }
  return event;
}
