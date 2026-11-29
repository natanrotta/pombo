import type { DeviceEventPayloads, DeviceEventType } from "@pingo/shared-types";
import type {
  DeviceEvent,
  EventRange,
  IDeviceEventsRepository,
} from "@modules/events/domain/repository/device-events-repository.interface";

/** In-memory event log for specs. `append` plays the connector. */
export class InMemoryDeviceEventsRepository implements IDeviceEventsRepository {
  private events: DeviceEvent[] = [];
  private readonly lastSeq = new Map<string, number>();

  append<T extends DeviceEventType>(
    deviceId: string,
    type: T,
    payload: DeviceEventPayloads[T],
  ): number {
    const seq = (this.lastSeq.get(deviceId) ?? 0) + 1;
    this.lastSeq.set(deviceId, seq);
    this.events.push({
      deviceId,
      seq,
      type,
      payload,
      createdAt: new Date("2025-01-01"),
    } as DeviceEvent);
    return seq;
  }

  /** Drops the events up to `seq`, as the retention purge does. */
  purgeUpTo(deviceId: string, seq: number): void {
    this.events = this.events.filter(
      (event) => event.deviceId !== deviceId || event.seq > seq,
    );
  }

  async getRange(deviceId: string): Promise<EventRange> {
    return {
      firstSeq:
        this.events.find((event) => event.deviceId === deviceId)?.seq ?? null,
      lastSeq: this.lastSeq.get(deviceId) ?? 0,
    };
  }

  async listAfter(
    deviceId: string,
    seq: number,
    limit: number,
  ): Promise<DeviceEvent[]> {
    return this.events
      .filter((event) => event.deviceId === deviceId && event.seq > seq)
      .slice(0, limit);
  }

  async purge(): Promise<number> {
    return 0;
  }
}
