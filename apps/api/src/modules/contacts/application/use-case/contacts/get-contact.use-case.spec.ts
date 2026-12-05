import { InMemoryContactsRepository } from "@modules/contacts/test/in-memory-contacts.repository";
import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { GetContactUseCase } from "./get-contact.use-case";

describe("GetContactUseCase", () => {
  const contacts = new InMemoryContactsRepository(new InMemoryTagsRepository());
  const sut = new GetContactUseCase(contacts);

  it("returns the account's contact, and 404 for anyone else's", async () => {
    const { id } = await contacts.create({
      accountId: "a",
      name: "Ana",
      nameSource: "USER",
      email: "ana@example.com",
      phone: null,
      tagIds: [],
      source: "MANUAL",
    });
    await expect(sut.execute("a", id)).resolves.toMatchObject({ id });
    await expect(sut.execute("b", id)).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.CONTACT_NOT_FOUND,
    });
  });
});
