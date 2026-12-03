import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";
import { mockMessageTemplatesRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeSync } from "@modules/whatsapp-official/test/official.factory";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockQueueProvider } from "@test/mocks";
import { SyncAccountTemplatesUseCase } from "./sync-account-templates.use-case";

function setup(enabled = true) {
  const context = makeOfficialContext({ WHATSAPP_OFFICIAL_ENABLED: enabled });
  context.accounts.listAccounts.mockResolvedValue([
    {
      officialAccountId: "official-account-1",
      wabaId: "100",
      deviceIds: ["device-1"],
    },
    {
      officialAccountId: "official-account-2",
      wabaId: "200",
      deviceIds: ["device-2"],
    },
  ]);
  const templates = mockMessageTemplatesRepository();
  templates.startSync.mockImplementation(async (officialAccountId) => ({
    id: `sync-${officialAccountId}`,
    isNew: true,
    sync: makeSync({ savedTemplates: 1 }),
  }));
  const queues = mockQueueProvider();
  const sut = new SyncAccountTemplatesUseCase(
    context.official,
    context.accounts,
    new StartTemplateSyncService(templates, queues),
  );
  return { ...context, templates, queues, sut };
}

describe("SyncAccountTemplatesUseCase", () => {
  it("imports the templates of every WABA of the account", async () => {
    const { sut, accounts, templates } = setup();
    const sync = await sut.execute("account-1", null);
    expect(accounts.listAccounts).toHaveBeenCalledWith("account-1");
    expect(templates.startSync.mock.calls.map(([id]) => id)).toEqual([
      "official-account-1",
      "official-account-2",
    ]);
    expect(sync).toMatchObject({ status: "RUNNING", savedTemplates: 2 });
  });

  it("imports only those of the WABA of one device", async () => {
    const { sut, templates } = setup();
    await sut.execute("account-1", "device-2");
    expect(templates.startSync).toHaveBeenCalledTimes(1);
    expect(templates.startSync).toHaveBeenCalledWith(
      "official-account-2",
      expect.any(Date),
    );
  });

  it("does not see a device of another account", async () => {
    const { sut, templates } = setup();
    await expect(
      sut.execute("account-1", "device-of-another-account"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect(templates.startSync).not.toHaveBeenCalled();
  });

  it("is null without an official device", async () => {
    const { sut, accounts } = setup();
    accounts.listAccounts.mockResolvedValue([]);
    await expect(sut.execute("account-1", null)).resolves.toBeNull();
  });

  it("refuses when the official API is off", async () => {
    const { sut, templates } = setup(false);
    await expect(sut.execute("account-1", null)).rejects.toMatchObject({
      code: ErrorCodes.OFFICIAL_DISABLED,
    });
    expect(templates.startSync).not.toHaveBeenCalled();
  });
});
