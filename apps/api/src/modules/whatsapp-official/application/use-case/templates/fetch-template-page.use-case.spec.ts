import type { MetaTemplate } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { TEMPLATE_FETCH_QUEUE } from "@modules/whatsapp-official/domain/value-object/official-queues";
import { mockMessageTemplatesRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { mockQueueProvider } from "@test/mocks";
import { FetchTemplatePageUseCase } from "./fetch-template-page.use-case";

const work = { syncId: "sync-1", page: 2 };
const template: MetaTemplate = {
  id: "7",
  name: "order_update",
  language: "pt_BR",
  category: "UTILITY",
  status: "APPROVED",
  quality: null,
  rejectedReason: null,
  parameterFormat: "POSITIONAL",
  components: [],
};

function setup() {
  const context = makeOfficialContext();
  const templates = mockMessageTemplatesRepository();
  const queues = mockQueueProvider();
  templates.findPageToFetch.mockResolvedValue({
    officialAccountId: "official-account-1",
    cursor: "cursor-2",
  });
  const sut = new FetchTemplatePageUseCase(
    templates,
    context.accounts,
    context.meta,
    context.official,
    queues,
  );
  return { ...context, templates, queues, execute: () => sut.execute(work) };
}

describe("FetchTemplatePageUseCase", () => {
  it("saves the page, and only then asks for the next one", async () => {
    const { execute, meta, templates, queues, accounts } = setup();
    const page = { templates: [template], nextCursor: "cursor-3" };
    meta.answer("listTemplates", page);
    templates.savePage.mockImplementation(async () => {
      expect(queues.announce).not.toHaveBeenCalled();
      return true;
    });
    await execute();

    expect(accounts.findAccountCredentialsInternal).toHaveBeenCalledWith(
      "official-account-1",
    );
    expect(meta.callsTo("listTemplates")).toEqual([
      ["meta-token", "100", "cursor-2"],
    ]);
    expect(templates.savePage).toHaveBeenCalledExactlyOnceWith(
      work,
      page,
      expect.any(Date),
    );
    expect(queues.announce.mock.calls).toEqual([
      [TEMPLATE_FETCH_QUEUE, { syncId: "sync-1", page: 3 }],
    ]);
  });

  it("the last page has no next one", async () => {
    const { execute, templates, queues } = setup();
    await execute();
    expect(templates.savePage).toHaveBeenCalledOnce();
    expect(queues.announce).not.toHaveBeenCalled();
  });

  it("asks for nothing when another job saved the page first", async () => {
    const { execute, meta, templates, queues } = setup();
    meta.answer("listTemplates", {
      templates: [template],
      nextCursor: "cursor-3",
    });
    templates.savePage.mockResolvedValue(false);
    await execute();
    expect(queues.announce).not.toHaveBeenCalled();
  });

  it("does not call Meta for a page that the sync is not waiting for", async () => {
    const { execute, templates, meta } = setup();
    templates.findPageToFetch.mockResolvedValue(null);
    await execute();
    expect(meta.calls).toEqual([]);
  });

  it("does nothing when the account was deleted", async () => {
    const { execute, accounts, meta, templates } = setup();
    accounts.findAccountCredentialsInternal.mockResolvedValue(null);
    await execute();
    expect(meta.calls).toEqual([]);
    expect(templates.endSync).not.toHaveBeenCalled();
  });

  it.each([
    [190, "auth_invalid"],
    [100, "invalid_request"],
  ])(
    "%i would not change, so it ends with the reason",
    async (code, reason) => {
      const { execute, meta, templates, queues } = setup();
      meta.answer("listTemplates", new MetaApiError(code, "secret"));
      await expect(execute()).resolves.toBeUndefined();

      expect(templates.endSync).toHaveBeenCalledExactlyOnceWith(
        "sync-1",
        reason,
        expect.any(Date),
      );
      expect(templates.savePage).not.toHaveBeenCalled();
      expect(queues.announce).not.toHaveBeenCalled();
    },
  );

  it.each([
    new MetaApiError(80008, null),
    new MetaApiError(2, null),
    new MetaUnreachableError(true),
  ])("is tried again: %s", async (error) => {
    const { execute, meta, templates } = setup();
    meta.answer("listTemplates", error);
    await expect(execute()).rejects.toBe(error);
    expect(templates.endSync).not.toHaveBeenCalled();
  });

  it("is tried again when the page could not be saved", async () => {
    const { execute, templates, queues } = setup();
    templates.savePage.mockRejectedValue(new Error("no database"));
    await expect(execute()).rejects.toThrow("no database");
    expect(templates.endSync).not.toHaveBeenCalled();
    expect(queues.announce).not.toHaveBeenCalled();
  });
});
