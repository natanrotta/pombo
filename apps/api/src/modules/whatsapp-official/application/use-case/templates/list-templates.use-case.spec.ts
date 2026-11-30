import { mockMessageTemplatesRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import {
  makeSync,
  makeTemplate,
} from "@modules/whatsapp-official/test/official.factory";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { ListTemplatesUseCase } from "./list-templates.use-case";

function setup() {
  const context = makeOfficialContext();
  const templates = mockMessageTemplatesRepository();
  const sut = new ListTemplatesUseCase(context.official, templates);
  return { ...context, templates, sut };
}

describe("ListTemplatesUseCase", () => {
  it("has the templates of the WABA and the last import", async () => {
    const { sut, templates } = setup();
    const template = makeTemplate();
    const sync = makeSync({ status: "DONE" });
    templates.list.mockResolvedValue([template]);
    templates.lastSync.mockResolvedValue(sync);

    await expect(sut.execute("account-1", "device-1")).resolves.toEqual({
      templates: [template.toJSON()],
      sync,
    });
    expect(templates.list).toHaveBeenCalledWith("official-account-1");
    expect(templates.lastSync).toHaveBeenCalledWith("official-account-1");
  });

  it("is empty before the first import", async () => {
    await expect(setup().sut.execute("account-1", "device-1")).resolves.toEqual(
      { templates: [], sync: null },
    );
  });

  it("does not see another account's device", async () => {
    const { sut, accounts, templates } = setup();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(sut.execute("account-2", "device-1")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(templates.list).not.toHaveBeenCalled();
  });
});
