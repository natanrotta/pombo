import { startBackgroundJobs } from "./background-jobs";
import { startRepeating } from "./start-repeating";

const stop = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("./start-repeating", () => ({ startRepeating: vi.fn(() => stop) }));
vi.mock("@core/http/logger", () => ({ logger: { error: vi.fn() } }));
const flushApiUsage = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@modules/account/infrastructure/job/api-usage.job", () => ({
  API_USAGE_FLUSH_INTERVAL_MS: 10_000,
  flushApiUsage,
}));
vi.mock("@modules/alerts/infrastructure/job/alerts.job", () => ({
  runAlerts: vi.fn(),
}));
vi.mock("@modules/queues/infrastructure/job/queues.job", () => ({
  runQueueMaintenance: vi.fn(),
}));
vi.mock("@modules/replies/infrastructure/job/replies.job", () => ({
  runReplies: vi.fn(),
}));
vi.mock(
  "@modules/whatsapp-official/infrastructure/job/template-auto-sync.job",
  () => ({
    TEMPLATE_AUTO_SYNC_INTERVAL_MS: 600_000,
    runTemplateAutoSync: vi.fn(),
  }),
);

const started = () =>
  vi.mocked(startRepeating).mock.calls.map(([name]) => name);

describe("startBackgroundJobs", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a web process looks for problems and writes its API request counts", () => {
    startBackgroundJobs("web");
    expect(started()).toEqual(["alerts", "api-usage"]);
    expect(startRepeating).toHaveBeenCalledWith(
      "api-usage",
      10_000,
      flushApiUsage,
      expect.anything(),
    );
  });

  it("runs every job in a worker", () => {
    startBackgroundJobs("worker");
    expect(started()).toEqual([
      // A worker serves no API: it has no requests to count.
      "alerts",
      "replies",
      "queues",
      "template-auto-sync",
    ]);
  });

  it("imports the templates again every 10 minutes", () => {
    startBackgroundJobs("all");
    expect(startRepeating).toHaveBeenCalledWith(
      "template-auto-sync",
      600_000,
      expect.any(Function),
      expect.anything(),
    );
  });

  it("stops every job it started, then writes the last API counts", async () => {
    await startBackgroundJobs("all")();
    expect(stop).toHaveBeenCalledTimes(5);
    expect(flushApiUsage).toHaveBeenCalledTimes(1);
    expect(flushApiUsage.mock.invocationCallOrder[0]).toBeGreaterThan(
      Math.max(...stop.mock.invocationCallOrder),
    );
  });

  it("a worker has no counts to write when it stops", async () => {
    await startBackgroundJobs("worker")();
    expect(flushApiUsage).not.toHaveBeenCalled();
  });
});
