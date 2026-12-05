import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { DeleteTagUseCase } from "./delete-tag.use-case";

describe("DeleteTagUseCase", () => {
  it("deletes the account's tag, and 404 for anyone else's", async () => {
    const tags = new InMemoryTagsRepository();
    const sut = new DeleteTagUseCase(tags);
    const lead = tags.seed({ accountId: "a" });
    await expect(sut.execute("b", lead.id)).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.TAG_NOT_FOUND,
    });
    await sut.execute("a", lead.id);
    expect(tags.rows.has(lead.id)).toBe(false);
  });
});
