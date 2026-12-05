import { InMemoryContactsRepository } from "@modules/contacts/test/in-memory-contacts.repository";
import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { CreateContactUseCase } from "./create-contact.use-case";

describe("CreateContactUseCase", () => {
  let tags: InMemoryTagsRepository;
  let contacts: InMemoryContactsRepository;
  let sut: CreateContactUseCase;

  beforeEach(() => {
    tags = new InMemoryTagsRepository();
    contacts = new InMemoryContactsRepository(tags);
    sut = new CreateContactUseCase(contacts, tags);
  });

  it("creates a manual contact with its phone in E.164 and its tags", async () => {
    const lead = tags.seed({ accountId: "a", label: "Lead" });
    const contact = await sut.execute({
      accountId: "a",
      name: "Ana",
      email: "ana@example.com",
      phone: { number: "(48) 99102-3381" },
      tagIds: [lead.id],
    });
    expect(contact).toMatchObject({
      name: "Ana",
      email: "ana@example.com",
      phone: { e164: "+5548991023381", country: "BR" },
      tags: [{ id: lead.id, label: "Lead" }],
      source: "MANUAL",
    });
  });

  it("refuses a contact with neither e-mail nor phone", async () => {
    await expect(
      sut.execute({ accountId: "a", name: "Ana" }),
    ).rejects.toMatchObject({
      statusCode: 422,
      code: ErrorCodes.CONTACT_NEEDS_EMAIL_OR_PHONE,
    });
  });

  it("refuses an impossible phone", async () => {
    await expect(
      sut.execute({ accountId: "a", name: "Ana", phone: { number: "123" } }),
    ).rejects.toMatchObject({
      statusCode: 422,
      code: ErrorCodes.CONTACT_INVALID_PHONE,
    });
  });

  it("refuses an e-mail another live contact of the account has", async () => {
    await sut.execute({ accountId: "a", name: "Ana", email: "x@y.com" });
    await expect(
      sut.execute({ accountId: "a", name: "Bia", email: "x@y.com" }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: ErrorCodes.CONTACT_EMAIL_TAKEN,
    });
    // Another account may have it.
    await expect(
      sut.execute({ accountId: "b", name: "Bia", email: "x@y.com" }),
    ).resolves.toMatchObject({ email: "x@y.com" });
  });

  it("takes the phone of a deleted contact", async () => {
    const phone = { number: "48991023381" };
    const first = await sut.execute({ accountId: "a", name: "Ana", phone });
    await contacts.softDelete("a", first.id);
    await expect(
      sut.execute({ accountId: "a", name: "Bia", phone }),
    ).resolves.toMatchObject({ phone: { e164: "+5548991023381" } });
  });

  it("refuses the phone of a live contact", async () => {
    const phone = { number: "48991023381" };
    await sut.execute({ accountId: "a", name: "Ana", phone });
    await expect(
      sut.execute({ accountId: "a", name: "Bia", phone }),
    ).rejects.toMatchObject({ code: ErrorCodes.CONTACT_PHONE_TAKEN });
  });

  it("refuses another account's tag as not found", async () => {
    const theirs = tags.seed({ accountId: "b" });
    await expect(
      sut.execute({
        accountId: "a",
        name: "Ana",
        email: "ana@example.com",
        tagIds: [theirs.id],
      }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.TAG_NOT_FOUND,
    });
    expect(contacts.rows.size).toBe(0);
  });
});
