import { InMemoryContactsRepository } from "@modules/contacts/test/in-memory-contacts.repository";
import { InMemoryTagsRepository } from "@modules/contacts/test/in-memory-tags.repository";
import { ListTagsUseCase } from "./list-tags.use-case";

describe("ListTagsUseCase", () => {
  it("lists the account's tags by label, with their live contacts", async () => {
    const tags = new InMemoryTagsRepository();
    const contacts = new InMemoryContactsRepository(tags);
    const vip = tags.seed({ accountId: "a", label: "VIP" });
    const lead = tags.seed({ accountId: "a", label: "Lead" });
    tags.seed({ accountId: "b", label: "Alheia" });
    const add = (email: string) =>
      contacts.create({
        accountId: "a",
        name: email,
        nameSource: "USER",
        email,
        phone: null,
        tagIds: [vip.id],
        source: "MANUAL",
      });
    await add("a@x.com");
    const gone = await add("b@x.com");
    await contacts.softDelete("a", gone.id);

    await expect(new ListTagsUseCase(tags).execute("a")).resolves.toEqual([
      { id: lead.id, label: "Lead", color: "blue", contactCount: 0 },
      { id: vip.id, label: "VIP", color: "blue", contactCount: 1 },
    ]);
  });
});
