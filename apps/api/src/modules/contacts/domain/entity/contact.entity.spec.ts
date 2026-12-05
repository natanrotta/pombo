import { makeContact } from "@modules/contacts/test/contact.factory";
import { parsePhone } from "../value-object/phone";

describe("Contact", () => {
  it("serializes to the shared contract", () => {
    const contact = makeContact({
      phone: parsePhone("(48) 99102-3381"),
      tags: [{ id: "t1", label: "Lead", color: "green" }],
    });
    expect(contact.toJSON()).toEqual({
      id: "contact-1",
      name: "Ana Souza",
      email: "ana@example.com",
      phone: {
        e164: "+5548991023381",
        country: "BR",
        nationalNumber: "48991023381",
      },
      tags: [{ id: "t1", label: "Lead", color: "green" }],
      source: "MANUAL",
      createdAt: "2026-01-01T12:00:00.000Z",
      updatedAt: "2026-01-02T12:00:00.000Z",
    });
  });

  it("has no phone when it has none", () => {
    expect(makeContact().toJSON().phone).toBeNull();
  });

  it("knows its tags and whether it was deleted", () => {
    const contact = makeContact({
      tags: [{ id: "t1", label: "Lead", color: "green" }],
      deletedAt: new Date(),
    });
    expect(contact.tagIds).toEqual(["t1"]);
    expect(contact.isDeleted).toBe(true);
    expect(contact.nameSource).toBe("USER");
    expect(makeContact().isDeleted).toBe(false);
  });
});
