import { apiUrl } from "@/core/http/apiUrl";

export interface EventStreamHandlers {
  /** An unnamed event, its `data` read as JSON (`undefined` when it is not). */
  onMessage: (data: unknown) => void;
  /** A named event (`event: <name>`), one of the names asked for. */
  onNamed: (name: string, data: unknown) => void;
  /** The stream dropped (or went silent); it opens again after `delayMs`. */
  onDown?: (delayMs: number) => void;
}

export interface EventStreamOptions {
  /** A stream that delivers nothing (no event, no heartbeat) for this long is
   *  taken for dead and opened again: a proxy or a sleeping laptop can leave a
   *  connection that looks open and carries nothing. */
  staleAfterMs?: number;
}

const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

/** How long to wait before the next try: it doubles up to 30 s, and each wait
 *  is spread over its upper half, so the tabs of a deploy do not come back
 *  all at once. */
export function backoffDelay(attempt: number, random = Math.random): number {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
  return Math.round(ceiling / 2 + (random() * ceiling) / 2);
}

const parse = (raw: unknown): unknown => {
  if (typeof raw !== "string") return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
};

/**
 * Follows a Server-Sent Events route of the API with the session cookie, and
 * opens it again whenever it drops. Returns how to close it for good.
 *
 * The browser would retry at a fixed pace, and not at all after an HTTP error
 * (a 401 when the session must be renewed, a 429): so every drop closes the
 * source and the retries, with backoff, are ours.
 */
export function openEventStream(
  path: string,
  names: readonly string[],
  handlers: EventStreamHandlers,
  { staleAfterMs }: EventStreamOptions = {},
): () => void {
  if (typeof EventSource === "undefined") return () => undefined;

  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let isClosed = false;

  const drop = (current: EventSource): void => {
    current.close();
    clearTimeout(watchdog);
    if (source !== current || isClosed) return;
    source = null;
    const delay = backoffDelay(attempt);
    attempt += 1;
    timer = setTimeout(connect, delay);
    handlers.onDown?.(delay);
  };

  const connect = (): void => {
    timer = undefined;
    const current = new EventSource(apiUrl(path), { withCredentials: true });
    source = current;
    const watch = (): void => {
      if (staleAfterMs === undefined) return;
      clearTimeout(watchdog);
      watchdog = setTimeout(() => drop(current), staleAfterMs);
    };
    // Whatever arrives proves that the stream works.
    const alive = (): void => {
      attempt = 0;
      watch();
    };
    watch();
    current.onmessage = (event: MessageEvent) => {
      alive();
      handlers.onMessage(parse(event.data));
    };
    for (const name of names) {
      current.addEventListener(name, (event) => {
        alive();
        handlers.onNamed(name, parse((event as MessageEvent).data));
      });
    }
    current.onerror = () => drop(current);
  };

  // Back on the network: no reason to wait out the backoff.
  const reconnectNow = (): void => {
    if (isClosed || source || timer === undefined) return;
    clearTimeout(timer);
    connect();
  };

  window.addEventListener("online", reconnectNow);
  connect();

  return () => {
    isClosed = true;
    clearTimeout(timer);
    clearTimeout(watchdog);
    window.removeEventListener("online", reconnectNow);
    source?.close();
    source = null;
  };
}
