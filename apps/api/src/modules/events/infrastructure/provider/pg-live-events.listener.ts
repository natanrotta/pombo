import { inject, injectable } from "tsyringe";
import {
  HISTORY_SYNC_STATUSES,
  type HistorySyncProgressDTO,
  LIVE_EVENT_TYPES,
  type LiveEventDTO,
  type LiveEventType,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type {
  ILiveEventsListener,
  LiveStream,
} from "@modules/events/domain/provider/live-events-listener.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { PgListenConnection } from "./pg-listen-connection";

/** Written by the triggers of migration `20261203120400_live_events`. */
export const LIVE_EVENTS_CHANNEL = "live_events";

const isLiveEventType = (value: unknown): value is LiveEventType =>
  (LIVE_EVENT_TYPES as readonly unknown[]).includes(value);
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;
const optionalId = (value: unknown): string | null =>
  isId(value) ? value : null;

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** The numbers of an import (`s`): from the connector for the pairing one,
 *  from `PrismaHistorySyncsRepository.notifyInternal` for a "sync now". */
function parseHistorySync(value: unknown): HistorySyncProgressDTO | null {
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
    errorCode: optionalId(errorCode),
  };
}

/** `r` of `message.created` (migration `20261212100000_device_profile_and_live_direction`). */
const DIRECTIONS = { in: "inbound", out: "outbound" } as const;

/** The notice of a trigger (`{a, t, d, c?, m?, r?, s?}`), or null when it is
 *  not one. `s` only comes with `history_sync.progress`, which needs it; `r`
 *  with `message.created`, where an unknown one is left out. */
export function parseLiveNotice(
  payload: string,
): { accountId: string; event: LiveEventDTO } | null {
  let notice: unknown;
  try {
    notice = JSON.parse(payload);
  } catch {
    return null;
  }
  if (typeof notice !== "object" || notice === null) return null;
  const { a, t, d, c, m, r, s } = notice as Record<string, unknown>;
  if (!isId(a) || !isLiveEventType(t) || !isId(d)) return null;
  const event: LiveEventDTO = {
    type: t,
    deviceId: d,
    chatId: optionalId(c),
    messageId: optionalId(m),
  };
  if (t === "message.created" && (r === "in" || r === "out")) {
    event.direction = DIRECTIONS[r];
  }
  if (t === "history_sync.progress") {
    const historySync = parseHistorySync(s);
    if (!historySync) return null;
    event.historySync = historySync;
  }
  return { accountId: a, event };
}

/** `LISTEN live_events`, opened with the first stream. */
@injectable()
export class PgLiveEventsListener implements ILiveEventsListener {
  private readonly streams = new Map<string, Set<LiveStream>>();
  private readonly connection: PgListenConnection;
  private isShutDown = false;

  constructor(
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {
    this.connection = new PgListenConnection(LIVE_EVENTS_CHANNEL, logger, {
      notification: (payload) => this.dispatch(payload),
      // The first streams opened before it listened, and a lost connection
      // missed what was told meanwhile.
      listening: () => this.each((stream) => stream.resync()),
    });
  }

  subscribe(accountId: string, stream: LiveStream): () => void {
    // A request that got here while the server shut down would hold it open.
    if (this.isShutDown) {
      stream.end();
      return () => undefined;
    }
    let streams = this.streams.get(accountId);
    if (!streams) {
      streams = new Set();
      this.streams.set(accountId, streams);
    }
    streams.add(stream);
    this.connection.start();
    return () => {
      const current = this.streams.get(accountId);
      current?.delete(stream);
      if (current?.size === 0) this.streams.delete(accountId);
    };
  }

  count(accountId: string): number {
    return this.streams.get(accountId)?.size ?? 0;
  }

  total(): number {
    let total = 0;
    for (const streams of this.streams.values()) total += streams.size;
    return total;
  }

  async shutdown(): Promise<void> {
    this.isShutDown = true;
    const open = [...this.streams.values()].flatMap((set) => [...set]);
    this.streams.clear();
    for (const stream of open) stream.end();
    await this.connection.stop();
  }

  private dispatch(payload: string): void {
    const notice = parseLiveNotice(payload);
    if (!notice) {
      // Whoever wrote it chose the text: only its size is logged.
      this.logger.warn(
        { length: payload.length },
        "ignored a live event it cannot read",
      );
      return;
    }
    for (const stream of this.streams.get(notice.accountId) ?? []) {
      stream.send(notice.event);
    }
  }

  private each(run: (stream: LiveStream) => void): void {
    for (const streams of this.streams.values()) {
      for (const stream of streams) run(stream);
    }
  }
}
