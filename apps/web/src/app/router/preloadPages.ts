/** How long the browser may wait for a quiet moment before it loads anyway. */
export const PRELOAD_IDLE_TIMEOUT_MS = 3_000;
/** Without `requestIdleCallback` (Safari): after the first paint settles. */
export const PRELOAD_FALLBACK_MS = 1_500;

type Loader = () => Promise<unknown>;

interface PreloadWindow {
  requestIdleCallback?: (
    callback: () => void,
    options?: { timeout: number },
  ) => number;
  cancelIdleCallback?: (id: number) => void;
  setTimeout: (callback: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  navigator: { connection?: { saveData?: boolean } };
}

/**
 * Loads the code of the other screens when the browser is idle, so the first
 * switch to each one does not wait on the network. Nothing on a connection that
 * asked to save data. A load that fails is left alone: the route loads it again
 * when it is opened. Returns what cancels it.
 */
export function schedulePagePreload(
  loaders: readonly Loader[],
  win: PreloadWindow = window as unknown as PreloadWindow,
): () => void {
  if (win.navigator.connection?.saveData) return () => {};
  const preload = () => {
    for (const load of loaders) load().catch(() => {});
  };
  if (win.requestIdleCallback && win.cancelIdleCallback) {
    const id = win.requestIdleCallback(preload, {
      timeout: PRELOAD_IDLE_TIMEOUT_MS,
    });
    return () => win.cancelIdleCallback?.(id);
  }
  const timer = win.setTimeout(preload, PRELOAD_FALLBACK_MS);
  return () => win.clearTimeout(timer);
}
