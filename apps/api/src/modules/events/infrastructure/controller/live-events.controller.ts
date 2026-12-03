import type { Request, Response } from "express";
import { container } from "tsyringe";
import { LIVE_HEARTBEAT_MS, type LiveReadyDTO } from "@pingo/shared-types";
import { OpenLiveStreamUseCase } from "@modules/events/application/use-case/live";

/** Before a proxy or a load balancer takes the stream for dead, and before the
 *  browser does (it reconnects after twice this long of silence). */
export const HEARTBEAT_MS = LIVE_HEARTBEAT_MS;
/**
 * A stream ends after about this long and the browser opens another one, which
 * signs in again: a session that ended or was revoked stops hearing within it.
 * Spread so the streams of a deploy do not all come back at once.
 */
export const STREAM_LIFETIME_MS = 5 * 60_000;
/** How long the browser waits to reconnect. */
export const RETRY_MS = 3000;
/** A reader this far behind gets closed; it reconnects and reads again. */
export const MAX_BUFFERED_BYTES = 1024 * 1024;

const lifetime = (): number =>
  Math.round(STREAM_LIFETIME_MS * (0.8 + Math.random() * 0.4));

/** The dashboard's live stream (Server-Sent Events). */
export class LiveEventsController {
  stream(req: Request, res: Response): void {
    const timers: NodeJS.Timeout[] = [];
    let isDone = false;
    let unsubscribe: () => void = () => undefined;

    const finish = (): void => {
      if (isDone) return;
      isDone = true;
      timers.forEach(clearTimeout);
      unsubscribe();
      res.end();
    };
    const write = (chunk: string): void => {
      if (isDone) return;
      res.write(chunk);
      if (res.writableLength > MAX_BUFFERED_BYTES) finish();
    };
    const send = (event: string | null, data: unknown): void =>
      write(
        `${event === null ? "" : `event: ${event}\n`}data: ${JSON.stringify(data)}\n\n`,
      );

    // Refuses before anything is written, so the error is a plain 429.
    unsubscribe = container
      .resolve(OpenLiveStreamUseCase)
      .execute(req.auth.accountId, {
        send: (event) => send(null, event),
        resync: () => send("resync", {}),
        end: finish,
      });

    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // nginx and the like would hold the events back.
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    write(`retry: ${RETRY_MS}\n\n`);
    const ready: LiveReadyDTO = { serverTime: new Date().toISOString() };
    send("ready", ready);

    timers.push(
      // A named event, not a comment: the browser never sees a comment, and
      // needs to know that the stream still works.
      setInterval(() => send("ping", {}), HEARTBEAT_MS),
      setTimeout(finish, lifetime()),
    );
    // The browser may have left already, while the session was checked.
    res.on("close", finish);
    if (res.destroyed) finish();
  }
}
