import { prisma } from "@core/database/prisma/prisma-client";
import { parsePhone } from "@modules/contacts/domain/value-object/phone";
import type { ContactFilter } from "@modules/contacts/domain/repository/contacts-repository.interface";
import { ErrorCodes } from "@shared/error/error-codes";
import { noTestDatabase } from "@test/database";
import { PrismaContactsRepository } from "./prisma-contacts.repository";
import { PrismaTagsRepository } from "./prisma-tags.repository";

describe.skipIf(noTestDatabase)("Prisma contacts and tags (Postgres)", () => {
  const contacts = new PrismaContactsRepository();
  const tags = new PrismaTagsRepository();
  let accountId: string;
  let otherId: string;

  const all: ContactFilter = { tagMatch: "any", email: "any", limit: 50 };
  const create = (
    name: string,
    email: string | null,
    phone: string | null = null,
    tagIds: string[] = [],
    account = accountId,
  ) =>
    contacts.create({
      accountId: account,
      name,
      nameSource: "USER",
      email,
      phone: phone ? parsePhone(phone) : null,
      tagIds,
      source: "MANUAL",
    });
  const names = async (filter: Partial<ContactFilter>) =>
    (await contacts.list(accountId, { ...all, ...filter })).contacts.map(
      (contact) => contact.name,
    );

  beforeEach(async () => {
    accountId = (await prisma.account.create({ data: { name: "contacts" } }))
      .id;
    otherId = (await prisma.account.create({ data: { name: "other" } })).id;
  });

  afterEach(async () => {
    await prisma.account.deleteMany({
      where: { id: { in: [accountId, otherId] } },
    });
  });

  it("searches name, e-mail and any piece of the phone, folded", async () => {
    await create("João Silva", "joao@x.com", "(48) 99102-3381");
    await create("Maria", "maria@acme.com");
    await create("Alheio João", null, "48991023382", [], otherId);

    expect(await names({ search: "joao" })).toEqual(["João Silva"]);
    expect(await names({ search: "ACME" })).toEqual(["Maria"]);
    expect(await names({ search: "9910-23" })).toEqual(["João Silva"]);
    expect(await names({ search: "50%" })).toEqual([]);
  });

  it("filters by tags (any or all), e-mail and creation, with the total", async () => {
    const lead = await tags.create(accountId, { label: "Lead", color: "blue" });
    const vip = await tags.create(accountId, { label: "VIP", color: "red" });
    await create("Ana", "ana@x.com", null, [lead.id, vip.id]);
    await create("Bia", null, "48991023381", [lead.id]);
    await create("Caio", "caio@x.com");

    expect(await names({ tagIds: [lead.id, vip.id] })).toEqual(["Bia", "Ana"]);
    expect(await names({ tagIds: [lead.id, vip.id], tagMatch: "all" })).toEqual(
      ["Ana"],
    );
    expect(await names({ email: "without" })).toEqual(["Bia"]);
    expect(await names({ email: "with" })).toEqual(["Caio", "Ana"]);
    expect(await names({ createdFrom: new Date(Date.now() + 60_000) })).toEqual(
      [],
    );

    const page = await contacts.list(accountId, { ...all, tagIds: [lead.id] });
    expect(page.total).toBe(2);
    expect(page.contacts[0]?.toJSON().tags).toEqual([lead.toJSON()]);
    expect(
      (await tags.list(accountId)).map(({ tag, contactCount }) => [
        tag.label,
        contactCount,
      ]),
    ).toEqual([
      ["Lead", 2],
      ["VIP", 1],
    ]);
  });

  it("pages by keyset without skipping or repeating", async () => {
    for (const name of ["A", "B", "C", "D", "E"])
      await create(name, `${name.toLowerCase()}@x.com`);
    const seen: string[] = [];
    let after: ContactFilter["after"];
    do {
      const page = await contacts.list(accountId, { ...all, limit: 2, after });
      expect(page.total).toBe(5);
      seen.push(...page.contacts.map((contact) => contact.name));
      after = page.next ?? undefined;
    } while (after);
    expect(seen).toEqual(["E", "D", "C", "B", "A"]);
  });

  it("keeps an e-mail and a phone to one live contact", async () => {
    await create("Ana", "ana@x.com", "48991023381");
    await expect(create("Bia", "ana@x.com")).rejects.toMatchObject({
      code: ErrorCodes.CONTACT_EMAIL_TAKEN,
    });
    await expect(
      create("Bia", "bia@x.com", "+55 48 99102-3381"),
    ).rejects.toMatchObject({
      code: ErrorCodes.CONTACT_PHONE_TAKEN,
    });
    // Another account is another base.
    await expect(
      create("Ana", "ana@x.com", "48991023381", [], otherId),
    ).resolves.toBeTruthy();
  });

  it("lets one of two concurrent creates have a new phone", async () => {
    const results = await Promise.allSettled([
      create("Ana", "ana@x.com", "48991023381"),
      create("Bia", "bia@x.com", "48991023381"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: ErrorCodes.CONTACT_PHONE_TAKEN },
    });
  });

  it("gives a deleted contact's phone and e-mail to a new one", async () => {
    const ana = await create("Ana", "ana@x.com", "48991023381");
    expect(await contacts.softDelete(accountId, ana.id)).toBe(true);
    const bia = await create("Bia", "ana@x.com", "48991023381");
    expect(bia.phone?.e164).toBe("+5548991023381");
    expect(await prisma.phone.count({ where: { account_id: accountId } })).toBe(
      1,
    );

    // Brought back, Ana has her e-mail taken.
    await expect(
      contacts.update(accountId, ana.id, { revive: true }),
    ).rejects.toMatchObject({ code: ErrorCodes.CONTACT_EMAIL_TAKEN });
  });

  it("changes the phone and the tags, dropping the old number", async () => {
    const lead = await tags.create(accountId, { label: "Lead", color: "blue" });
    const vip = await tags.create(accountId, { label: "VIP", color: "red" });
    const ana = await create("Ana", "ana@x.com", "48991023381", [lead.id]);

    const updated = await contacts.update(accountId, ana.id, {
      phone: parsePhone("+1 650 253 0000"),
      tagIds: [vip.id],
      addTagIds: [lead.id],
    });
    expect(updated?.toJSON()).toMatchObject({
      phone: { e164: "+16502530000", country: "US" },
      tags: [{ label: "Lead" }, { label: "VIP" }],
    });
    expect(
      await prisma.phone.findMany({
        where: { account_id: accountId },
        select: { e164: true },
      }),
    ).toEqual([{ e164: "+16502530000" }]);
    expect(await contacts.update(otherId, ana.id, { name: "X" })).toBeNull();
  });

  it("finds an import's contact: live by e-mail, by phone, then deleted", async () => {
    const ana = await create("Ana", "ana@x.com", "48991023381");
    expect(
      (await contacts.findForImport(accountId, "ana@x.com", null))?.id,
    ).toBe(ana.id);
    expect(
      (await contacts.findForImport(accountId, null, "+5548991023381"))?.id,
    ).toBe(ana.id);
    await contacts.softDelete(accountId, ana.id);
    const found = await contacts.findForImport(accountId, "ana@x.com", null);
    expect(found?.isDeleted).toBe(true);
    expect(await contacts.findForImport(otherId, "ana@x.com", null)).toBeNull();
  });

  it("tags and deletes in bulk the account's live contacts only", async () => {
    const lead = await tags.create(accountId, { label: "Lead", color: "blue" });
    const ana = await create("Ana", "ana@x.com");
    const bia = await create("Bia", "bia@x.com");
    const theirs = await create("Caio", "caio@x.com", null, [], otherId);
    const ids = [ana.id, bia.id, theirs.id];

    expect(await contacts.bulkTag(accountId, ids, "addTag", lead.id)).toBe(2);
    expect(await contacts.bulkTag(accountId, ids, "addTag", lead.id)).toBe(2);
    expect(
      await contacts.bulkTag(accountId, [ana.id], "removeTag", lead.id),
    ).toBe(1);
    expect(await contacts.bulkDelete(accountId, ids)).toBe(2);
    expect(await contacts.findById(otherId, theirs.id)).toBeTruthy();
  });

  it("keeps a label to one tag per account, whatever its case", async () => {
    const lead = await tags.create(accountId, { label: "Lead", color: "blue" });
    await expect(
      tags.create(accountId, { label: "LEAD", color: "red" }),
    ).rejects.toMatchObject({ code: ErrorCodes.TAG_LABEL_TAKEN });
    const vip = await tags.create(accountId, { label: "VIP", color: "red" });
    await expect(
      tags.update(accountId, vip.id, { label: "lead" }),
    ).rejects.toMatchObject({ code: ErrorCodes.TAG_LABEL_TAKEN });
    expect(await tags.update(otherId, vip.id, { color: "gray" })).toBeNull();

    const found = await tags.findOrCreateByLabels(
      accountId,
      ["lead", "Novo", "Outro"],
      "gray",
      1,
    );
    expect(found.map((tag) => tag.id)).toContain(lead.id);
    expect(found.map((tag) => tag.label).sort()).toEqual(["Lead", "Novo"]);
    expect(await tags.delete(otherId, lead.id)).toBe(false);
    expect(await tags.delete(accountId, lead.id)).toBe(true);
  });
});
