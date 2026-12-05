import type { TemplateImportService } from "@modules/whatsapp-official/application/service/template-import.service";
import { makeSync } from "@modules/whatsapp-official/test/official.factory";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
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
  const imports = {
    import: vi.fn<TemplateImportService["import"]>(async () =>
      makeSync({ savedTemplates: 1 }),
    ),
    importLater: vi.fn<TemplateImportService["importLater"]>(),
  };
  const sut = new SyncAccountTemplatesUseCase(
    context.official,
    context.accounts,
    imports as unknown as TemplateImportService,
  );
  return { ...context, imports, sut };
}

describe("SyncAccountTemplatesUseCase", () => {
  it("imports the templates of every WABA of the account, in the request", async () => {
    const { sut, accounts, imports } = setup();
    const sync = await sut.execute("account-1", null);
    expect(accounts.listAccounts).toHaveBeenCalledWith("account-1");
    expect(imports.import.mock.calls).toEqual([
      ["official-account-1"],
      ["official-account-2"],
    ]);
    expect(sync).toMatchObject({ status: "DONE", savedTemplates: 2 });
  });

  it("imports only those of the WABA of one device", async () => {
    const { sut, imports } = setup();
    await sut.execute("account-1", "device-2");
    expect(imports.import.mock.calls).toEqual([["official-account-2"]]);
  });

  it("answers with the failure of any WABA", async () => {
    const { sut, imports } = setup();
    imports.import.mockResolvedValueOnce(
      makeSync({ status: "FAILED", errorReason: "TOKEN_INVALID" }),
    );
    await expect(sut.execute("account-1", null)).resolves.toMatchObject({
      status: "FAILED",
      errorReason: "TOKEN_INVALID",
    });
  });

  it("leaves out a WABA deleted during the import", async () => {
    const { sut, imports } = setup();
    imports.import.mockResolvedValueOnce(null);
    await expect(sut.execute("account-1", null)).resolves.toMatchObject({
      savedTemplates: 1,
    });
  });

  it("does not see a device of another account", async () => {
    const { sut, imports } = setup();
    await expect(
      sut.execute("account-1", "device-of-another-account"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect(imports.import).not.toHaveBeenCalled();
  });

  it("is null without an official device", async () => {
    const { sut, accounts } = setup();
    accounts.listAccounts.mockResolvedValue([]);
    await expect(sut.execute("account-1", null)).resolves.toBeNull();
  });

  it("refuses when the official API is off", async () => {
    const { sut, imports } = setup(false);
    await expect(sut.execute("account-1", null)).rejects.toMatchObject({
      code: ErrorCodes.OFFICIAL_DISABLED,
    });
    expect(imports.import).not.toHaveBeenCalled();
  });
});
