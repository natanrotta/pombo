import type { LiveEventDTO } from "@pingo/shared-types";
import type {
  ILiveEventsListener,
  LiveStream,
} from "@modules/events/domain/provider/live-events-listener.interface";

/** `emit` plays Postgres; `reconnect` plays a lost connection coming back. */
export class FakeLiveEventsListener implements ILiveEventsListener {
  private readonly streams = new Map<LiveStream, string>();

  emit(accountId: string, event: LiveEventDTO): void {
    for (const [stream, owner] of this.streams) {
      if (owner === accountId) stream.send(event);
    }
  }

  reconnect(): void {
    for (const stream of this.streams.keys()) stream.resync();
  }

  subscribe(accountId: string, stream: LiveStream): () => void {
    this.streams.set(stream, accountId);
    return () => void this.streams.delete(stream);
  }

  count(accountId: string): number {
    return [...this.streams.values()].filter((owner) => owner === accountId)
      .length;
  }

  total(): number {
    return this.streams.size;
  }

  async shutdown(): Promise<void> {
    const open = [...this.streams.keys()];
    this.streams.clear();
    for (const stream of open) stream.end();
  }
}
