/**
 * Tells, at once, that a device has new events, whoever wrote them. It can miss
 * some while it reconnects, so whoever uses it also has to look from time to
 * time.
 */
export interface IDeviceEventsListener {
  /** Returns how to stop. */
  subscribe(listener: (deviceId: string) => void): () => void;
  shutdown(): Promise<void>;
}
