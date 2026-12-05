import { InMemoryContactsRepository } from "@modules/contacts/test/in-memory-contacts.repository";
import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { parsePhone } from "@modules/contacts/domain/value-object/phone";
import { ListContactsUseCase } from "./list-contacts.use-case";

describe("ListContactsUseCase", () => {
  const tags = new InMemoryTagsRepository();
  const contacts = new InMemoryContactsRepository(tags);
  const sut = new ListContactsUseCase(contacts);
  const all = {
    accountId: "a",
    tagMatch: "any",
    email: "any",
    limit: 50,
  } as const;

  beforeAll(async () => {
    for (let i = 1; i <= 5; i += 1) {
      await contacts.create({
        accountId: "a",
        name: `Contato ${i}`,
        nameSource: "USER",
        email: i % 2 ? `c${i}@x.com` : null,
        phone: parsePhone(`4899102338${i}`),
        tagIds: [],
        source: "MANUAL",
      });
    }
    await contacts.create({
      accountId: "b",
      name: "Alheio",
      nameSource: "USER",
      email: "z@x.com",
      phone: null,
      tagIds: [],
      source: "MANUAL",
    });
  });

  it("pages the account's contacts, the newest first, with the total", async () => {
    const first = await sut.execute({ ...all, limit: 2 });
    expect(first.contacts.map((c) => c.name)).toEqual([
      "Contato 5",
      "Contato 4",
    ]);
    expect(first.total).toBe(5);
    expect(first.nextCursor).not.toBeNull();

    const last = await sut.execute({
      ...all,
      limit: 3,
      cursor: first.nextCursor ?? undefined,
    });
    expect(last.contacts.map((c) => c.name)).toEqual([
      "Contato 3",
      "Contato 2",
      "Contato 1",
    ]);
    expect(last.nextCursor).toBeNull();
  });

  it("passes the filter on", async () => {
    const page = await sut.execute({ ...all, email: "without", search: "  " });
    expect(page.contacts.map((c) => c.name)).toEqual([
      "Contato 4",
      "Contato 2",
    ]);
    expect(page.total).toBe(2);
  });

  it("refuses a cursor it did not make", async () => {
    await expect(sut.execute({ ...all, cursor: "nope" })).rejects.toMatchObject(
      {
        statusCode: 400,
      },
    );
  });
});
