import type { Query, QueryClient } from "@tanstack/react-query";

/*
 * How a live event's read is written into a cached query: in turn with the
 * other reads of the same query (`inTurn`), once no load of it is on its way
 * (`untilIdle`), and tried once more when it fails (`onceMore`). The inbox
 * lists and the open conversation both patch their caches this way.
 */

/** Longer than any page load: past it, the patch is dropped (the next event
 *  or resync reads the chats again) rather than written under a load. */
const MAX_WAIT_MS = 30_000;

/**
 * Resolves once the query has no load on its way, or with `false` after
 * `MAX_WAIT_MS` (or once it is gone). A load of the next page is computed from
 * the pages it started with: a patch written meanwhile would be lost under it.
 */
export function untilIdle(
  queryClient: QueryClient,
  query: Query,
): Promise<boolean> {
  if (query.state.fetchStatus !== "fetching") return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (isIdle: boolean) => {
      clearTimeout(timer);
      unsubscribe();
      resolve(isIdle);
    };
    const timer = setTimeout(() => done(false), MAX_WAIT_MS);
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.query !== query) return;
      if (event.type === "removed") done(false);
      else if (query.state.fetchStatus !== "fetching") done(true);
    });
  });
}

/** A read that failed (a blip, a deploy) waits this long and is tried once
 *  more. */
const RETRY_DELAY_MS = 1_000;

export async function onceMore<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return read();
  }
}

/** The patches of a query, one after the other: a read that answered later
 *  never lands before one that answered earlier, nor over a newer one. */
const queues = new WeakMap<Query, Promise<void>>();

export function inTurn(query: Query, task: () => Promise<void>): Promise<void> {
  const next = (queues.get(query) ?? Promise.resolve()).then(task, task);
  queues.set(query, next);
  return next;
}
