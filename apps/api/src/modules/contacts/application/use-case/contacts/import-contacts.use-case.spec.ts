import { parsePhone } from "@modules/contacts/domain/value-object/phone";
import { InMemoryContactsRepository } from "@modules/contacts/test/in-memory-contacts.repository";
import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { ImportContactsUseCase } from "./import-contacts.use-case";

describe("ImportContactsUseCase", () => {
  let tags: InMemoryTagsRepository;
  let contacts: InMemoryContactsRepository;
  let sut: ImportContactsUseCase;

  const live = () =>
    [...contacts.rows.values()].filter((row) => !row.deletedAt);
  /** The one live contact the account has. */
  const only = () => {
    const rows = live();
    expect(rows).toHaveLength(1);
    const [row] = rows;
    if (!row) throw new Error("no contact");
    return row;
  };
  const run = (rows: Parameters<ImportContactsUseCase["execute"]>[0]["rows"]) =>
    sut.execute({ accountId: "a", rows, source: "MCP" });

  beforeEach(() => {
    tags = new InMemoryTagsRepository();
    contacts = new InMemoryContactsRepository(tags);
    sut = new ImportContactsUseCase(contacts, tags);
  });

  it("creates new contacts, keyed by e-mail or phone", async () => {
    await expect(
      run([
        { name: "Ana", email: "ANA@x.com" },
        { name: "Bia", phone: "(48) 99102-3381" },
        { email: "caio@x.com", phone: "+351 912 345 678" },
      ]),
    ).resolves.toEqual({
      created: 3,
      updated: 0,
      rejected: [],
      kept: [],
      ignoredTags: [],
    });
    expect(
      live().map((row) => [row.name, row.email, row.phone?.e164, row.source]),
    ).toEqual([
      ["Ana", "ana@x.com", undefined, "MCP"],
      ["Bia", null, "+5548991023381", "MCP"],
      ["caio", "caio@x.com", "+351912345678", "MCP"],
    ]);
  });

  it("rejects a bad line with its position and imports the rest", async () => {
    const result = await run([
      { name: "Sem contato" },
      { email: "not-an-email" },
      { email: "ok@x.com" },
      { phone: "123" },
      { phone: "48991023381", country: "XX" },
    ]);
    expect(result).toEqual({
      created: 1,
      updated: 0,
      rejected: [
        { index: 0, code: ErrorCodes.CONTACT_NEEDS_EMAIL_OR_PHONE },
        { index: 1, code: ErrorCodes.CONTACT_INVALID_EMAIL },
        { index: 3, code: ErrorCodes.CONTACT_INVALID_PHONE },
        { index: 4, code: ErrorCodes.CONTACT_INVALID_PHONE },
      ],
      kept: [],
      ignoredTags: [],
    });
  });

  it("fills only what the line carries, and never clears a field", async () => {
    const lead = tags.seed({ accountId: "a", label: "Lead" });
    await contacts.create({
      accountId: "a",
      name: "Ana",
      nameSource: "CHANNEL",
      email: null,
      phone: parsePhone("48991023381"),
      tagIds: [lead.id],
      source: "CHANNEL",
    });
    await expect(
      run([{ phone: "+55 48 99102-3381", email: "ana@x.com", tags: ["VIP"] }]),
    ).resolves.toEqual({
      created: 0,
      updated: 1,
      rejected: [],
      kept: [],
      ignoredTags: [],
    });
    const row = only();
    expect(row).toMatchObject({
      name: "Ana",
      nameSource: "CHANNEL",
      email: "ana@x.com",
      source: "CHANNEL",
    });
    expect(row.phone?.e164).toBe("+5548991023381");
    expect(row.tagIds).toHaveLength(2);
  });

  it("names a contact whose name came from the channel or is a placeholder", async () => {
    await run([{ email: "ana@x.com" }]);
    await run([{ email: "ana@x.com", name: "Ana Souza" }]);
    expect(live()).toMatchObject([{ name: "Ana Souza", nameSource: "USER" }]);
  });

  it("keeps a name a person gave, and says so", async () => {
    await run([{ email: "ana@x.com", name: "Ana" }]);
    await expect(
      run([{ email: "ana@x.com", name: "Outra Ana" }]),
    ).resolves.toMatchObject({ kept: [{ index: 0, fields: ["name"] }] });
    expect(live()).toMatchObject([{ name: "Ana", nameSource: "USER" }]);
  });

  it("brings back a deleted contact", async () => {
    await run([{ email: "ana@x.com", name: "Ana" }]);
    await contacts.bulkDelete("a", [only().id]);
    await expect(run([{ email: "ana@x.com" }])).resolves.toMatchObject({
      created: 0,
      updated: 1,
    });
    expect(live()).toHaveLength(1);
  });

  it("collapses the lines of one contact", async () => {
    const result = await run([
      { email: "ana@x.com", name: "Ana", tags: ["Lead"] },
      { email: "Ana@X.com", phone: "48991023381", tags: ["vip", "lead"] },
    ]);
    expect(result).toEqual({
      created: 1,
      updated: 0,
      rejected: [],
      kept: [],
      ignoredTags: [],
    });
    const row = only();
    expect(row.phone?.e164).toBe("+5548991023381");
    expect([...tags.rows.values()].map((tag) => tag.label)).toEqual([
      "Lead",
      "vip",
    ]);
    expect(row.tagIds).toHaveLength(2);
  });

  it("finds tags by label whatever the case, and creates the missing ones in gray", async () => {
    const lead = tags.seed({ accountId: "a", label: "Lead", color: "green" });
    tags.seed({ accountId: "b", label: "Novo" });
    await run([{ email: "ana@x.com", tags: ["LEAD", " Novo ", ""] }]);
    const created = [...tags.rows.values()].find(
      (tag) => tag.accountId === "a" && tag.label === "Novo",
    );
    expect(created?.color).toBe("gray");
    expect(only().tagIds).toEqual([lead.id, created?.id]);
  });

  it("rejects a line whose phone another live contact has", async () => {
    await run([{ email: "ana@x.com", phone: "48991023381" }]);
    const result = await run([
      { email: "bia@x.com", phone: "48991023381" },
      { email: "caio@x.com" },
    ]);
    expect(result).toEqual({
      created: 1,
      updated: 0,
      rejected: [{ index: 0, code: ErrorCodes.CONTACT_PHONE_TAKEN }],
      kept: [],
      ignoredTags: [],
    });
  });

  it("keeps the phone a contact has: an import only fills a blank one", async () => {
    await run([{ email: "ana@x.com", phone: "48991023381" }]);
    await expect(
      run([{ email: "ana@x.com", phone: "48991023382" }]),
    ).resolves.toEqual({
      created: 0,
      updated: 1,
      rejected: [],
      kept: [{ index: 0, fields: ["phone"] }],
      ignoredTags: [],
    });
    expect(only().phone?.e164).toBe("+5548991023381");
  });

  it("names a contact by its e-mail's user or number as a placeholder the channel may replace", async () => {
    await run([
      { email: "ana.souza@x.com" },
      { phone: "48991023381" },
      { phone: "48991023382", name: "Bia" },
    ]);
    expect(live().map((row) => [row.name, row.nameSource])).toEqual([
      ["ana.souza", "CHANNEL"],
      ["+5548991023381", "CHANNEL"],
      ["Bia", "USER"],
    ]);
  });

  it("updates a contact another import created meanwhile", async () => {
    const create = contacts.create.bind(contacts);
    vi.spyOn(contacts, "create").mockImplementationOnce(async (data) => {
      await create({ ...data, name: "ana@x.com", nameSource: "CHANNEL" });
      return create(data);
    });
    await expect(run([{ email: "ana@x.com", name: "Ana" }])).resolves.toEqual({
      created: 0,
      updated: 1,
      rejected: [],
      kept: [],
      ignoredTags: [],
    });
    expect(only().name).toBe("Ana");
  });

  it("takes at most 50 tags from a line", async () => {
    const labels = Array.from({ length: 60 }, (_, i) => `t${i}`);
    labels.forEach((label) => tags.seed({ accountId: "a", label }));
    await run([{ email: "ana@x.com", tags: labels }]);
    expect(only().tagIds).toHaveLength(50);
  });

  it("creates at most 20 new tags and reports the labels left out", async () => {
    tags.seed({ accountId: "a", label: "Lead" });
    const labels = Array.from({ length: 22 }, (_, i) => `t${i}`);
    const result = await run([
      { email: "ana@x.com", tags: ["Lead", ...labels.slice(0, 11)] },
      { email: "bia@x.com", tags: labels.slice(11) },
    ]);
    expect(result.ignoredTags).toEqual(["t20", "t21"]);
    expect(tags.rows.size).toBe(21);
    expect(live().map((row) => row.tagIds.length)).toEqual([12, 9]);
  });

  it("creates nothing when the same list comes again", async () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({
      name: `C${i}`,
      email: i % 2 ? `c${i}@x.com` : undefined,
      phone: i % 2 ? undefined : `4899100${String(i).padStart(4, "0")}`,
      tags: [`g${i % 5}`],
    }));
    await expect(run(rows)).resolves.toMatchObject({ created: 300 });
    await expect(run(rows)).resolves.toEqual({
      created: 0,
      updated: 300,
      rejected: [],
      kept: [],
      ignoredTags: [],
    });
    expect(live()).toHaveLength(300);
    expect(tags.rows.size).toBe(5);
  });

  it("keeps what the first line of a contact says; later lines only fill gaps", async () => {
    await expect(
      run([
        { email: "ana@x.com", name: "Ana" },
        { email: "ana@x.com", name: "Outra", phone: "48991023381" },
        { email: "ana@x.com", phone: "48991023382" },
      ]),
    ).resolves.toMatchObject({
      kept: [{ index: 0, fields: ["name", "phone"] }],
    });
    expect(only()).toMatchObject({ name: "Ana" });
    expect(only().phone?.e164).toBe("+5548991023381");
  });

  it("rejects a line whose contact was deleted while it ran", async () => {
    await run([{ email: "ana@x.com" }]);
    vi.spyOn(contacts, "update").mockResolvedValueOnce(null);
    await expect(run([{ email: "ana@x.com", name: "Ana" }])).resolves.toEqual({
      created: 0,
      updated: 0,
      rejected: [{ index: 0, code: ErrorCodes.CONTACT_NOT_FOUND }],
      kept: [],
      ignoredTags: [],
    });
  });

  it("refuses more than 500 lines", async () => {
    const rows = Array.from({ length: 501 }, (_, i) => ({
      email: `c${i}@x.com`,
    }));
    await expect(run(rows)).rejects.toMatchObject({ statusCode: 422 });
    expect(contacts.rows.size).toBe(0);
  });

  it("stops on an error that is not the line's, without looking again", async () => {
    vi.spyOn(contacts, "create").mockRejectedValueOnce(new Error("db down"));
    const find = vi.spyOn(contacts, "findForImport");
    await expect(run([{ email: "ana@x.com" }])).rejects.toThrow("db down");
    expect(find).toHaveBeenCalledTimes(1);
  });
});
