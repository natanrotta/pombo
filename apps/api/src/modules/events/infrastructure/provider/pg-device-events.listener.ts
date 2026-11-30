import { EventEmitter } from "node:events";
import { Client } from "pg";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { env } from "@core/config";
import { DEVICE_EVENTS_CHANNEL } from "@core/database/append-device-event";
import type { IDeviceEventsListener } from "@modules/events/domain/provider/device-events-listener.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const RECONNECT_MS = 2000;

/** `LISTEN`, on a connection of its own: a pooled one would lose it. It opens
 *  with the first listener. */
@injectable()
export class PgDeviceEventsListener implements IDeviceEventsListener {
  private readonly emitter = new EventEmitter().setMaxListeners(0);
  private client: Client | null = null;
  private timer: NodeJS.Timeout | undefined;
  private isStarted = false;
  private isStopped = false;

  constructor(
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  subscribe(listener: (deviceId: string) => void): () => void {
    this.emitter.on("event", listener);
    if (!this.isStarted) {
      this.isStarted = true;
      void this.connect();
    }
    return () => void this.emitter.off("event", listener);
  }

  async shutdown(): Promise<void> {
    this.isStopped = true;
    clearTimeout(this.timer);
    await this.client?.end().catch(() => undefined);
  }

  private async connect(): Promise<void> {
    if (this.isStopped) return;
    const client = new Client({
      connectionString: env.DATABASE_URL,
      connectionTimeoutMillis: 10_000,
      keepAlive: true,
    });
    let isLost = false;
    const lose = (): void => {
      if (isLost) return;
      isLost = true;
      client.removeAllListeners("notification");
      client.end().catch(() => undefined);
      if (this.isStopped) return;
      this.logger.warn({}, "lost the connection that listens to the events");
      this.timer = setTimeout(() => void this.connect(), RECONNECT_MS);
      this.timer.unref();
    };
    client.on("error", lose);
    client.on("end", lose);
    client.on("notification", ({ payload }) => {
      if (payload) this.emitter.emit("event", payload);
    });
    this.client = client;
    try {
      await client.connect();
      await client.query(`LISTEN ${DEVICE_EVENTS_CHANNEL}`);
    } catch {
      lose();
    }
  }
}
