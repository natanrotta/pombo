import type { LiveEventDTO } from "@pingo/shared-types";

/** One open live stream of the dashboard. */
export interface LiveStream {
  send(event: LiveEventDTO): void;
  /** Some events may have been missed: read again what is on screen. */
  resync(): void;
  /** The server is going away: close it. */
  end(): void;
}

/**
 * What changes in the chats and devices of an account, as it is committed, on
 * every replica of the API. Each replica tells only its own streams.
 */
export interface ILiveEventsListener {
  /** Returns how to stop. */
  subscribe(accountId: string, stream: LiveStream): () => void;
  /** The streams of the account open on this replica. */
  count(accountId: string): number;
  /** Every stream open on this replica. */
  total(): number;
  /** Ends every stream and stops listening. */
  shutdown(): Promise<void>;
}
