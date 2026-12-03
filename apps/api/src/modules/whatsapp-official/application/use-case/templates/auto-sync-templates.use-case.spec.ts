import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";
import { TEMPLATE_FETCH_QUEUE } from "@modules/whatsapp-official/domain/value-object/official-queues";
import { mockMessageTemplatesRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeSync } from "@modules/whatsapp-official/test/official.factory";
import {
  mockAppConfig,
  mockLoggerProvider,
  mockQueueProvider,
} from "@test/mocks";
import {
  AutoSyncTemplatesUseCase,
  TEMPLATE_AUTO_SYNC_BATCH,
  TEMPLATE_AUTO_SYNC_WAITING_REASONS,
} from "./auto-sync-templates.use-case";

const NOW = new Date("2026-03-31T12:00:00.000Z");

function setup(enabled = true) {
  const templates = mockMessageTemplatesRepository();
  templates.startSync.mockImplementation(async (officialAccountId) => ({
    id: `sync-${officialAccountId}`,
    isNew: true,
    sync: makeSync(),
  }));
  const queues = mockQueueProvider();
  const logger = mockLoggerProvider();
  const sut = new AutoSyncTemplatesUseCase(
    templates,
    new StartTemplateSyncService(templates, queues),
    mockAppConfig({ WHATSAPP_OFFICIAL_ENABLED: enabled }),
    logger,
  );
  return { templates, queues, logger, sut };
}

describe("AutoSyncTemplatesUseCase", () => {
  it("imports again the WABAs not imported in 6 hours, or whose import failed 30 minutes ago", async () => {
    const { sut, templates, queues } = setup();
    templates.listStaleInternal.mockResolvedValue(["waba-a", "waba-b"]);

    await expect(sut.execute(NOW)).resolves.toBe(2);

    expect(templates.listStaleInternal).toHaveBeenCalledWith(
      {
        startedBefore: new Date("2026-03-31T06:00:00.000Z"),
        failedBefore: new Date("2026-03-31T11:30:00.000Z"),
        waitingReasons: TEMPLATE_AUTO_SYNC_WAITING_REASONS,
      },
      TEMPLATE_AUTO_SYNC_BATCH,
    );
    expect(templates.startSync.mock.calls.map(([id]) => id)).toEqual([
      "waba-a",
      "waba-b",
    ]);
    expect(queues.announce).toHaveBeenCalledWith(TEMPLATE_FETCH_QUEUE, {
      syncId: "sync-waba-a",
      page: 0,
    });
  });

  it("goes on with the others when one fails", async () => {
    const { sut, templates, logger } = setup();
    templates.listStaleInternal.mockResolvedValue(["waba-a", "waba-b"]);
    templates.startSync.mockRejectedValueOnce(new Error("database is gone"));

    await expect(sut.execute(NOW)).resolves.toBe(1);

    expect(templates.startSync).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith(
      { officialAccountId: "waba-a", error: "database is gone" },
      expect.any(String),
    );
  });

  it("an import that failed on the token or the account waits as long as a done one", () => {
    expect(TEMPLATE_AUTO_SYNC_WAITING_REASONS).toEqual(
      expect.arrayContaining([
        "auth_invalid",
        "permission_missing",
        "account_blocked",
      ]),
    );
    expect(TEMPLATE_AUTO_SYNC_WAITING_REASONS).not.toContain("rate_limited");
    expect(TEMPLATE_AUTO_SYNC_WAITING_REASONS).not.toContain("unknown_error");
  });

  it("does nothing when the official API is off", async () => {
    const { sut, templates } = setup(false);
    await expect(sut.execute(NOW)).resolves.toBe(0);
    expect(templates.listStaleInternal).not.toHaveBeenCalled();
  });
});
