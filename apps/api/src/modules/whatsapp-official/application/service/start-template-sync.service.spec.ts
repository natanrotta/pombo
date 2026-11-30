import { mockQueueProvider } from "@test/mocks";
import { TEMPLATE_FETCH_QUEUE } from "@modules/whatsapp-official/domain/value-object/official-queues";
import { mockMessageTemplatesRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeSync } from "@modules/whatsapp-official/test/official.factory";
import { StartTemplateSyncService } from "./start-template-sync.service";

function setup(isNew: boolean) {
  const templates = mockMessageTemplatesRepository();
  const queues = mockQueueProvider();
  const sync = makeSync();
  templates.startSync.mockResolvedValue({ id: "sync-1", isNew, sync });
  return {
    templates,
    queues,
    sync,
    sut: new StartTemplateSyncService(templates, queues),
  };
}

describe("StartTemplateSyncService", () => {
  it("asks for the first page of a new one", async () => {
    const { sut, templates, queues, sync } = setup(true);

    await expect(sut.start("official-account-1")).resolves.toEqual(sync);
    expect(templates.startSync).toHaveBeenCalledWith(
      "official-account-1",
      expect.any(Date),
    );
    expect(queues.announce).toHaveBeenCalledExactlyOnceWith(
      TEMPLATE_FETCH_QUEUE,
      { syncId: "sync-1", page: 0 },
    );
  });

  it("returns the one that is already running", async () => {
    const { sut, queues, sync } = setup(false);
    await expect(sut.start("official-account-1")).resolves.toEqual(sync);
    expect(queues.announce).not.toHaveBeenCalled();
  });
});
