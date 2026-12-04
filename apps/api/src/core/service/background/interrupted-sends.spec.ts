import { DI_TOKENS } from "@core/container/tokens";
import { logger } from "@core/http/logger";
import {
  INTERRUPTED_SENDS_INTERVAL_MS,
  runInterruptedSends,
} from "./interrupted-sends";

const registry = vi.hoisted(() => new Map<unknown, unknown>());
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: (token: unknown) => registry.get(token) },
}));
vi.mock("@core/http/logger", () => ({ logger: { warn: vi.fn() } }));

const NOW = new Date("2026-12-04T12:00:00.000Z");
const TWO_MINUTES_AGO = new Date(NOW.getTime() - 2 * 60_000);

describe("runInterruptedSends", () => {
  const failInterruptedSendsInternal = vi.fn();
  const settleStaleRepliesInternal = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    failInterruptedSendsInternal.mockResolvedValue(0);
    settleStaleRepliesInternal.mockResolvedValue(0);
    registry.set(DI_TOKENS.ConversationsRepository, {
      failInterruptedSendsInternal,
    });
    registry.set(DI_TOKENS.InstagramInteractionsRepository, {
      settleStaleRepliesInternal,
    });
  });
  afterEach(() => vi.useRealTimers());

  it("runs every minute", () => {
    expect(INTERRUPTED_SENDS_INTERVAL_MS).toBe(60_000);
  });

  it("fails only what has been open for two minutes: a send of right now is another request's", async () => {
    await runInterruptedSends();
    expect(failInterruptedSendsInternal).toHaveBeenCalledExactlyOnceWith(
      TWO_MINUTES_AGO,
      NOW,
    );
    expect(settleStaleRepliesInternal).toHaveBeenCalledExactlyOnceWith(
      TWO_MINUTES_AGO,
    );
  });

  it("says nothing when there was nothing", async () => {
    await runInterruptedSends();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("warns with how many it settled, and nothing of them", async () => {
    failInterruptedSendsInternal.mockResolvedValue(2);
    settleStaleRepliesInternal.mockResolvedValue(1);
    await runInterruptedSends();
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      { failed: 2, replies: 1 },
      "interrupted sends settled",
    );
  });
});
