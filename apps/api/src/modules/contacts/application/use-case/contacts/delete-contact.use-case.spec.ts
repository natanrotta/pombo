import { InMemoryContactsRepository } from "@modules/contacts/test/in-memory-contacts.repository";
import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { DeleteContactUseCase } from "./delete-contact.use-case";

describe("DeleteContactUseCase", () => {
  const contacts = new InMemoryContactsRepository(new InMemoryTagsRepository());
  const sut = new DeleteContactUseCase(contacts);

  it("soft deletes the account's contact once", async () => {
    const { id } = await contacts.create({
      accountId: "a",
      name: "Ana",
      nameSource: "USER",
      email: "ana@example.com",
      phone: null,
      tagIds: [],
      source: "MANUAL",
    });
    await expect(sut.execute("b", id)).rejects.toMatchObject({
      code: ErrorCodes.CONTACT_NOT_FOUND,
    });
    await sut.execute("a", id);
    expect(contacts.rows.get(id)?.deletedAt).toBeInstanceOf(Date);
    await expect(sut.execute("a", id)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
