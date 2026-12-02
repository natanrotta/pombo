import { EventEmitter } from "node:events";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { DEVICE_EVENTS_CHANNEL } from "@core/database/append-device-event";
import type { IDeviceEventsListener } from "@modules/events/domain/provider/device-events-listener.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { PgListenConnection } from "./pg-listen-connection";

/** `LISTEN` to the device log. It opens with the first listener. */
@injectable()
export class PgDeviceEventsListener implements IDeviceEventsListener {
  private readonly emitter = new EventEmitter().setMaxListeners(0);
  private readonly connection: PgListenConnection;

  constructor(
    @inject(DI_TOKENS.LoggerProvider)
    logger: ILoggerProvider,
  ) {
    this.connection = new PgListenConnection(DEVICE_EVENTS_CHANNEL, logger, {
      notification: (deviceId) => this.emitter.emit("event", deviceId),
      // The readers also look from time to time.
      reconnected: () => undefined,
    });
  }

  subscribe(listener: (deviceId: string) => void): () => void {
    this.emitter.on("event", listener);
    this.connection.start();
    return () => void this.emitter.off("event", listener);
  }

  async shutdown(): Promise<void> {
    await this.connection.stop();
  }
}
