import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { CreateTagUseCase } from "./create-tag.use-case";

describe("CreateTagUseCase", () => {
  it("creates a tag; the label is the account's alone, whatever its case", async () => {
    const tags = new InMemoryTagsRepository();
    const sut = new CreateTagUseCase(tags);
    await expect(
      sut.execute({ accountId: "a", label: "Lead", color: "teal" }),
    ).resolves.toMatchObject({ label: "Lead", color: "teal" });
    await expect(
      sut.execute({ accountId: "a", label: "LEAD", color: "red" }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: ErrorCodes.TAG_LABEL_TAKEN,
    });
    await expect(
      sut.execute({ accountId: "b", label: "Lead", color: "red" }),
    ).resolves.toMatchObject({ label: "Lead" });
  });
});
