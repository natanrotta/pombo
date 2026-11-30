interface Logger {
  error(context: Record<string, unknown>, message: string): void;
}

/**
 * Runs `task` now and again `intervalMs` after each run ENDS, so a slow run
 * never overlaps the next. A failure is logged and the next run goes on.
 * Returns a function that stops it and waits for the run in progress.
 */
export function startRepeating(
  name: string,
  intervalMs: number,
  task: () => Promise<void>,
  logger: Logger,
): () => Promise<void> {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  const run = async (): Promise<void> => {
    try {
      await task();
    } catch (error) {
      logger.error(
        {
          job: name,
          message: error instanceof Error ? error.message : String(error),
        },
        "background job failed",
      );
    }
    if (stopped) return;
    timer = setTimeout(() => {
      current = run();
    }, intervalMs);
    timer.unref();
  };
  current = run();

  return async () => {
    stopped = true;
    clearTimeout(timer);
    await current;
  };
}
