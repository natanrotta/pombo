import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";
import { mockMessageTemplatesRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeSync } from "@modules/whatsapp-official/test/official.factory";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockQueueProvider } from "@test/mocks";
import { SyncTemplatesUseCase } from "./sync-templates.use-case";

function setup() {
  const context = makeOfficialContext();
  const templates = mockMessageTemplatesRepository();
  const sync = makeSync();
  templates.startSync.mockResolvedValue({ id: "sync-1", isNew: true, sync });
  const sut = new SyncTemplatesUseCase(
    context.official,
    new StartTemplateSyncService(templates, mockQueueProvider()),
  );
  return { ...context, templates, sync, sut };
}

describe("SyncTemplatesUseCase", () => {
  it("imports the templates of the WABA of the device", async () => {
    const { sut, templates, sync } = setup();
    await expect(sut.execute("account-1", "device-1")).resolves.toEqual(sync);
    expect(templates.startSync).toHaveBeenCalledWith(
      "official-account-1",
      expect.any(Date),
    );
  });

  it("does not see another account's device", async () => {
    const { sut, accounts, templates } = setup();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(sut.execute("account-2", "device-1")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(templates.startSync).not.toHaveBeenCalled();
  });
});
