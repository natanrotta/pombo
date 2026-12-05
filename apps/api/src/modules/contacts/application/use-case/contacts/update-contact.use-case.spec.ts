import { InMemoryContactsRepository } from "@modules/contacts/test/in-memory-contacts.repository";
import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { parsePhone } from "@modules/contacts/domain/value-object/phone";
import { ErrorCodes } from "@shared/error/error-codes";
import { UpdateContactUseCase } from "./update-contact.use-case";

describe("UpdateContactUseCase", () => {
  let tags: InMemoryTagsRepository;
  let contacts: InMemoryContactsRepository;
  let sut: UpdateContactUseCase;
  let id: string;

  beforeEach(async () => {
    tags = new InMemoryTagsRepository();
    contacts = new InMemoryContactsRepository(tags);
    sut = new UpdateContactUseCase(contacts, tags);
    ({ id } = await contacts.create({
      accountId: "a",
      name: "Ana",
      nameSource: "CHANNEL",
      email: "ana@example.com",
      phone: parsePhone("48991023381"),
      tagIds: [],
      source: "CHANNEL",
    }));
  });

  it("renames the contact as the user's name", async () => {
    await sut.execute({ accountId: "a", id, name: "Ana Souza" });
    expect(contacts.rows.get(id)).toMatchObject({
      name: "Ana Souza",
      nameSource: "USER",
    });
  });

  it("keeps the channel's name when the name did not change", async () => {
    await sut.execute({ accountId: "a", id, name: "Ana" });
    expect(contacts.rows.get(id)?.nameSource).toBe("CHANNEL");
  });

  it("changes the phone, clears the e-mail and sets the tags", async () => {
    const [lead, vip] = [
      tags.seed({ accountId: "a" }),
      tags.seed({ accountId: "a" }),
    ];
    await sut.execute({ accountId: "a", id, tagIds: [lead.id, vip.id] });
    const contact = await sut.execute({
      accountId: "a",
      id,
      email: null,
      phone: { number: "+1 650 253 0000" },
      tagIds: [vip.id],
    });
    expect(contact).toMatchObject({
      email: null,
      phone: { e164: "+16502530000", country: "US" },
      tags: [{ id: vip.id }],
    });
  });

  it("refuses to leave the contact with neither e-mail nor phone", async () => {
    await sut.execute({ accountId: "a", id, phone: null });
    await expect(
      sut.execute({ accountId: "a", id, email: null }),
    ).rejects.toMatchObject({
      code: ErrorCodes.CONTACT_NEEDS_EMAIL_OR_PHONE,
    });
  });

  it("refuses an impossible phone", async () => {
    await expect(
      sut.execute({ accountId: "a", id, phone: { number: "1" } }),
    ).rejects.toMatchObject({ code: ErrorCodes.CONTACT_INVALID_PHONE });
  });

  it("is 404 for another account's contact or a deleted one", async () => {
    await expect(
      sut.execute({ accountId: "b", id, name: "X" }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.CONTACT_NOT_FOUND,
    });
    await contacts.softDelete("a", id);
    await expect(
      sut.execute({ accountId: "a", id, name: "X" }),
    ).rejects.toMatchObject({ code: ErrorCodes.CONTACT_NOT_FOUND });
  });

  it("refuses another account's tag", async () => {
    const theirs = tags.seed({ accountId: "b" });
    await expect(
      sut.execute({ accountId: "a", id, tagIds: [theirs.id] }),
    ).rejects.toMatchObject({ code: ErrorCodes.TAG_NOT_FOUND });
  });
});
