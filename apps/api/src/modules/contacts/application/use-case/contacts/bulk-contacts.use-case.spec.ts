import { InMemoryContactsRepository } from "@modules/contacts/test/in-memory-contacts.repository";
import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { BulkContactsUseCase } from "./bulk-contacts.use-case";

describe("BulkContactsUseCase", () => {
  let tags: InMemoryTagsRepository;
  let contacts: InMemoryContactsRepository;
  let sut: BulkContactsUseCase;
  let ids: string[];
  let first: string;
  let second: string;
  let theirs: string;

  const add = (accountId: string, email: string) =>
    contacts.create({
      accountId,
      name: email,
      nameSource: "USER",
      email,
      phone: null,
      tagIds: [],
      source: "MANUAL",
    });

  beforeEach(async () => {
    tags = new InMemoryTagsRepository();
    contacts = new InMemoryContactsRepository(tags);
    sut = new BulkContactsUseCase(contacts, tags);
    theirs = (await add("b", "c@x.com")).id;
    first = (await add("a", "a@x.com")).id;
    second = (await add("a", "b@x.com")).id;
    ids = [first, second, theirs];
  });

  it("adds and removes a tag on the account's contacts only", async () => {
    const tag = tags.seed({ accountId: "a" });
    await expect(
      sut.execute({
        accountId: "a",
        contactIds: ids,
        action: "addTag",
        tagId: tag.id,
      }),
    ).resolves.toEqual({ affected: 2 });
    expect(contacts.rows.get(theirs)?.tagIds).toEqual([]);
    await expect(
      sut.execute({
        accountId: "a",
        contactIds: [first],
        action: "removeTag",
        tagId: tag.id,
      }),
    ).resolves.toEqual({ affected: 1 });
    expect(contacts.rows.get(second)?.tagIds).toEqual([tag.id]);
  });

  it("deletes the account's contacts only", async () => {
    await expect(
      sut.execute({ accountId: "a", contactIds: ids, action: "delete" }),
    ).resolves.toEqual({ affected: 2 });
    expect(contacts.rows.get(theirs)?.deletedAt).toBeNull();
  });

  it("refuses another account's tag, or none", async () => {
    const alien = tags.seed({ accountId: "b" });
    await expect(
      sut.execute({
        accountId: "a",
        contactIds: ids,
        action: "addTag",
        tagId: alien.id,
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.TAG_NOT_FOUND });
    await expect(
      sut.execute({ accountId: "a", contactIds: ids, action: "removeTag" }),
    ).rejects.toMatchObject({ code: ErrorCodes.TAG_NOT_FOUND });
  });
});
