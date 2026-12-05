import type { MetaTemplate } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { mockMessageTemplatesRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeSync } from "@modules/whatsapp-official/test/official.factory";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import {
  MAX_TEMPLATE_PAGES,
  TemplateImportService,
} from "./template-import.service";

const metaTemplate = (id: string): MetaTemplate => ({
  id,
  name: `t_${id}`,
  language: "pt_BR",
  category: "UTILITY",
  status: "APPROVED",
  quality: null,
  rejectedReason: null,
  parameterFormat: "POSITIONAL",
  components: [],
});

/** A promise that the test ends. */
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};

function setup() {
  const context = makeOfficialContext();
  const templates = mockMessageTemplatesRepository();
  templates.saveImport.mockImplementation(async (_id, saved) =>
    makeSync({ savedTemplates: saved.length }),
  );
  templates.failImport.mockImplementation(async (_id, reason) =>
    makeSync({ status: "FAILED", errorReason: reason }),
  );
  const sut = new TemplateImportService(
    templates,
    context.accounts,
    context.meta,
    context.official,
    context.logger,
  );
  return { ...context, templates, sut };
}

describe("TemplateImportService", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  beforeEach(() => void vi.useFakeTimers({ now }));
  afterEach(() => void vi.useRealTimers());

  it("reads every page of the WABA and saves them all at once", async () => {
    const { sut, meta, templates } = setup();
    meta.answer(
      "listTemplates",
      { templates: [metaTemplate("1")], nextCursor: "after-1" },
      { templates: [metaTemplate("2")], nextCursor: null },
    );
    await expect(sut.import("official-account-1")).resolves.toMatchObject({
      status: "DONE",
      savedTemplates: 2,
    });
    expect(meta.callsTo("listTemplates").map(([, , cursor]) => cursor)).toEqual(
      [null, "after-1"],
    );
    expect(templates.saveImport).toHaveBeenCalledExactlyOnceWith(
      "official-account-1",
      [metaTemplate("1"), metaTemplate("2")],
      now,
      now,
    );
  });

  it("a refusal of Meta is the import's result, and saves nothing", async () => {
    const { sut, meta, templates } = setup();
    const refusal = new MetaApiError(190, null);
    meta.answer(
      "listTemplates",
      { templates: [metaTemplate("1")], nextCursor: "after-1" },
      refusal,
    );
    await expect(sut.import("official-account-1")).resolves.toMatchObject({
      status: "FAILED",
      errorReason: refusal.reason,
    });
    expect(templates.failImport).toHaveBeenCalledExactlyOnceWith(
      "official-account-1",
      refusal.reason,
      now,
    );
    expect(templates.saveImport).not.toHaveBeenCalled();
  });

  it("never saves a part as if it were all", async () => {
    const { sut, meta, templates } = setup();
    meta.answer(
      "listTemplates",
      ...Array.from({ length: MAX_TEMPLATE_PAGES }, (_, page) => ({
        templates: [],
        nextCursor: `after-${page}`,
      })),
    );
    await sut.import("official-account-1");
    expect(meta.callsTo("listTemplates")).toHaveLength(MAX_TEMPLATE_PAGES);
    expect(templates.failImport).toHaveBeenCalledWith(
      "official-account-1",
      "unknown_error",
      now,
    );
    expect(templates.saveImport).not.toHaveBeenCalled();
  });

  it("an error that is not Meta's answer is thrown", async () => {
    const { sut, meta, templates } = setup();
    meta.answer("listTemplates", new MetaUnreachableError(false));
    await expect(sut.import("official-account-1")).rejects.toBeInstanceOf(
      MetaUnreachableError,
    );
    expect(templates.failImport).not.toHaveBeenCalled();
  });

  it("is null when the WABA is gone", async () => {
    const { sut, accounts, meta } = setup();
    accounts.findAccountCredentialsInternal.mockResolvedValue(null);
    await expect(sut.import("official-account-1")).resolves.toBeNull();
    expect(meta.calls).toHaveLength(0);
  });

  it("who asks while one runs gets that one", async () => {
    const { sut, templates } = setup();
    const saving = deferred<ReturnType<typeof makeSync>>();
    templates.saveImport.mockReturnValueOnce(saving.promise);
    const first = sut.import("official-account-1");
    const second = sut.import("official-account-1");
    saving.resolve(makeSync({ savedTemplates: 3 }));
    expect(await first).toBe(await second);
    expect(templates.saveImport).toHaveBeenCalledOnce();
  });

  describe("after a webhook", () => {
    it("imports in the background", async () => {
      const { sut, templates } = setup();
      sut.importLater("official-account-1");
      await vi.waitFor(() =>
        expect(templates.saveImport).toHaveBeenCalledOnce(),
      );
    });

    it("one that came during an import is followed by another", async () => {
      const { sut, templates } = setup();
      const saving = deferred<ReturnType<typeof makeSync>>();
      templates.saveImport.mockReturnValueOnce(saving.promise);
      const running = sut.import("official-account-1");
      sut.importLater("official-account-1");
      sut.importLater("official-account-1");
      saving.resolve(makeSync());
      await running;
      await vi.waitFor(() =>
        expect(templates.saveImport).toHaveBeenCalledTimes(2),
      );
    });

    it("a failure is logged, with no detail of the account's data", async () => {
      const { sut, meta, logger } = setup();
      meta.answer("listTemplates", new MetaUnreachableError(false));
      sut.importLater("official-account-1");
      await vi.waitFor(() =>
        expect(logger.error).toHaveBeenCalledWith(
          {
            officialAccountId: "official-account-1",
            error: "Error",
          },
          expect.any(String),
        ),
      );
    });
  });
});
