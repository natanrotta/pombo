import type { IDeviceEventsListener } from "@modules/events/domain/provider/device-events-listener.interface";

/** `emit` plays Postgres. */
export class FakeDeviceEventsListener implements IDeviceEventsListener {
  private readonly listeners = new Set<(deviceId: string) => void>();

  get size(): number {
    return this.listeners.size;
  }

  emit(deviceId: string): void {
    for (const listener of this.listeners) listener(deviceId);
  }

  subscribe(listener: (deviceId: string) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  async shutdown(): Promise<void> {
    this.listeners.clear();
  }
}
