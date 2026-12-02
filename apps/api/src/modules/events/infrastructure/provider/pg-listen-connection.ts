import { Client } from "pg";
import { env } from "@core/config";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const RECONNECT_MS = 2000;

export interface PgListenHandlers {
  notification: (payload: string) => void;
  /** The connection came back after it was lost: what was told meanwhile
   *  never arrives. */
  reconnected: () => void;
}

/**
 * `LISTEN` on a connection of its own (a pooled one would lose it), that comes
 * back by itself when it drops.
 */
export class PgListenConnection {
  private client: Client | null = null;
  private timer: NodeJS.Timeout | undefined;
  private isStarted = false;
  private isStopped = false;
  private wasLost = false;

  constructor(
    private readonly channel: string,
    private readonly logger: ILoggerProvider,
    private readonly handlers: PgListenHandlers,
  ) {}

  /** Once; the next calls do nothing. */
  start(): void {
    if (this.isStarted) return;
    this.isStarted = true;
    void this.connect();
  }

  async stop(): Promise<void> {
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
      this.wasLost = true;
      client.removeAllListeners("notification");
      client.end().catch(() => undefined);
      if (this.isStopped) return;
      this.logger.warn(
        { channel: this.channel },
        "lost the connection that listens to the events",
      );
      this.timer = setTimeout(() => void this.connect(), RECONNECT_MS);
      this.timer.unref();
    };
    client.on("error", lose);
    client.on("end", lose);
    client.on("notification", ({ payload }) => {
      if (payload) this.handlers.notification(payload);
    });
    this.client = client;
    try {
      await client.connect();
      await client.query(`LISTEN ${this.channel}`);
    } catch {
      lose();
      return;
    }
    if (this.wasLost && !isLost) this.handlers.reconnected();
  }
}
