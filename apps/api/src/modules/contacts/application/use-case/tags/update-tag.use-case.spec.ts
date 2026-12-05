import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { UpdateTagUseCase } from "./update-tag.use-case";

describe("UpdateTagUseCase", () => {
  const tags = new InMemoryTagsRepository();
  const sut = new UpdateTagUseCase(tags);
  const lead = tags.seed({ accountId: "a", label: "Lead" });
  tags.seed({ accountId: "a", label: "VIP" });

  it("renames and recolors", async () => {
    await expect(
      sut.execute({
        accountId: "a",
        id: lead.id,
        label: "lead",
        color: "pink",
      }),
    ).resolves.toEqual({ id: lead.id, label: "lead", color: "pink" });
  });

  it("refuses another tag's label", async () => {
    await expect(
      sut.execute({ accountId: "a", id: lead.id, label: "vip" }),
    ).rejects.toMatchObject({ code: ErrorCodes.TAG_LABEL_TAKEN });
  });

  it("is 404 for another account's tag", async () => {
    await expect(
      sut.execute({ accountId: "b", id: lead.id, color: "red" }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.TAG_NOT_FOUND,
    });
  });
});
