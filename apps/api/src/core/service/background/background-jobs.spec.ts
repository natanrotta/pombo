import { startBackgroundJobs } from "./background-jobs";
import { startRepeating } from "./start-repeating";

const stop = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("./start-repeating", () => ({ startRepeating: vi.fn(() => stop) }));
vi.mock("@core/http/logger", () => ({ logger: { error: vi.fn() } }));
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

  it("only looks for problems in a web process", () => {
    startBackgroundJobs("web");
    expect(started()).toEqual(["alerts"]);
  });

  it("runs every job in a worker", () => {
    startBackgroundJobs("worker");
    expect(started()).toEqual([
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

  it("stops every job it started", async () => {
    await startBackgroundJobs("all")();
    expect(stop).toHaveBeenCalledTimes(4);
  });
});
