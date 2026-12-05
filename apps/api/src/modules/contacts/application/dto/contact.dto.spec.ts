import type { z } from "zod";
import type {
  BulkContactsRequestDTO,
  CreateContactRequestDTO,
  ListContactsRequestDTO,
  UpdateContactRequestDTO,
} from "@pingo/shared-types";
import {
  BulkContactsDTOSchema,
  CreateContactDTOSchema,
  ImportContactsDTOSchema,
  ListContactsDTOSchema,
  TagContactsDTOSchema,
  UpdateContactDTOSchema,
} from "./contact.dto";

const TAG = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

describe("ListContactsDTOSchema", () => {
  it("defaults to every contact, 50 per page", () => {
    expect(ListContactsDTOSchema.parse({})).toEqual({
      tagMatch: "any",
      email: "any",
      limit: 50,
    });
  });

  it("drops repeated tags, which would never match all", () => {
    expect(ListContactsDTOSchema.parse({ tagIds: [TAG, TAG] }).tagIds).toEqual([
      TAG,
    ]);
  });

  it("reads the day bounds as instants", () => {
    const { createdFrom } = ListContactsDTOSchema.parse({
      createdFrom: "2026-03-01T00:00:00-03:00",
    });
    expect(createdFrom).toEqual(new Date("2026-03-01T03:00:00Z"));
  });

  it.each<Record<string, unknown>>([
    { tagIds: [] },
    { tagIds: ["x"] },
    { tagMatch: "none" },
    { email: "maybe" },
    { createdFrom: "2026-03-01" },
    { limit: 0 },
    { limit: 101 },
    { search: "x".repeat(101) },
    { accountId: "x" },
  ])("refuses %j", (body) => {
    expect(ListContactsDTOSchema.safeParse(body).success).toBe(false);
  });

  it("accepts exactly the body the shared contract declares", () => {
    expectTypeOf<
      z.input<typeof ListContactsDTOSchema>
    >().toEqualTypeOf<ListContactsRequestDTO>();
  });
});

describe("CreateContactDTOSchema", () => {
  it("stores the e-mail in lower case and drops repeated tags", () => {
    expect(
      CreateContactDTOSchema.parse({
        name: " Ana ",
        email: " Ana@Example.COM ",
        tagIds: [TAG, TAG],
      }),
    ).toEqual({ name: "Ana", email: "ana@example.com", tagIds: [TAG] });
  });

  it("leaves the phone to the use case", () => {
    expect(
      CreateContactDTOSchema.parse({
        name: "Ana",
        phone: { number: "123", country: "BR" },
      }).phone,
    ).toEqual({ number: "123", country: "BR" });
  });

  it.each<Record<string, unknown>>([
    { name: "" },
    { name: "Ana", email: "not-an-email" },
    { name: "Ana", phone: { number: "" } },
    { name: "Ana", phone: { number: "48", country: "BRA" } },
    { name: "Ana", tagIds: ["x"] },
    { name: "Ana", source: "API" },
  ])("refuses %j", (body) => {
    expect(CreateContactDTOSchema.safeParse(body).success).toBe(false);
  });

  it("accepts exactly the body the shared contract declares", () => {
    expectTypeOf<
      z.input<typeof CreateContactDTOSchema>
    >().toEqualTypeOf<CreateContactRequestDTO>();
  });
});

describe("UpdateContactDTOSchema", () => {
  it("takes null to clear the e-mail or the phone", () => {
    expect(UpdateContactDTOSchema.parse({ email: null, phone: null })).toEqual({
      email: null,
      phone: null,
    });
  });

  it("accepts exactly the body the shared contract declares", () => {
    expectTypeOf<
      z.input<typeof UpdateContactDTOSchema>
    >().toEqualTypeOf<UpdateContactRequestDTO>();
  });
});

describe("BulkContactsDTOSchema", () => {
  it("asks for the tag to add or remove one", () => {
    const body = { contactIds: [TAG], action: "addTag" };
    expect(BulkContactsDTOSchema.safeParse(body).success).toBe(false);
    expect(
      BulkContactsDTOSchema.safeParse({ ...body, tagId: TAG }).success,
    ).toBe(true);
    expect(
      BulkContactsDTOSchema.safeParse({ ...body, action: "delete" }).success,
    ).toBe(true);
  });

  it("takes up to 500 contacts", () => {
    const ids = (n: number) =>
      Array.from(
        { length: n },
        (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      );
    const body = (n: number) => ({ contactIds: ids(n), action: "delete" });
    expect(BulkContactsDTOSchema.safeParse(body(500)).success).toBe(true);
    expect(BulkContactsDTOSchema.safeParse(body(501)).success).toBe(false);
    expect(BulkContactsDTOSchema.safeParse(body(0)).success).toBe(false);
  });

  it("accepts exactly the body the shared contract declares", () => {
    expectTypeOf<
      z.input<typeof BulkContactsDTOSchema>
    >().toEqualTypeOf<BulkContactsRequestDTO>();
  });
});

describe("ImportContactsDTOSchema", () => {
  it("takes 1 to 500 loose lines: each field is checked by the import", () => {
    expect(
      ImportContactsDTOSchema.safeParse({
        contacts: [{ email: "not-an-email", country: "XX", tags: ["a"] }],
      }).success,
    ).toBe(true);
    expect(ImportContactsDTOSchema.safeParse({ contacts: [] }).success).toBe(
      false,
    );
    const many = Array.from({ length: 501 }, () => ({ email: "a@x.com" }));
    expect(ImportContactsDTOSchema.safeParse({ contacts: many }).success).toBe(
      false,
    );
    expect(
      ImportContactsDTOSchema.safeParse({ contacts: [{ age: 3 }] }).success,
    ).toBe(false);
  });
});

describe("TagContactsDTOSchema", () => {
  const ID = "3f1c2f0e-0000-4000-8000-000000000001";

  it("adds or removes a tag, never deletes", () => {
    expect(
      TagContactsDTOSchema.parse({
        contactIds: [ID, ID],
        action: "addTag",
        tagId: ID,
      }).contactIds,
    ).toEqual([ID]);
    expect(
      TagContactsDTOSchema.safeParse({
        contactIds: [ID],
        action: "delete",
        tagId: ID,
      }).success,
    ).toBe(false);
    expect(
      TagContactsDTOSchema.safeParse({ contactIds: [ID], action: "addTag" })
        .success,
    ).toBe(false);
  });
});
