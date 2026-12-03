import type { z } from "zod";
import type { CreateApiTokenRequestDTO } from "@pingo/shared-types";
import { CreateApiTokenDTOSchema } from "./api-token.dto";

const valid: CreateApiTokenRequestDTO = {
  name: "Agente",
  scopes: ["read", "send"],
  deviceIds: ["7c9e6679-7425-40de-944b-e07fc1f90ae7"],
  recipientRule: "anyone",
  allowedRecipients: [],
  allowMediaUrls: false,
};

describe("CreateApiTokenDTOSchema", () => {
  it("normalizes the recipients to what a send is compared against", () => {
    const { allowedRecipients } = CreateApiTokenDTOSchema.parse({
      ...valid,
      allowedRecipients: [
        "+55 (11) 99999-0000",
        "5511999990000",
        " 99@lid ",
        "1-2@g.us",
      ],
    });
    expect(allowedRecipients).toEqual(["5511999990000", "99@lid", "1-2@g.us"]);
  });

  it("refuses a recipient that could never match", () => {
    // Silently dropping it could leave an empty list, which means "anyone".
    for (const recipient of ["", "Ana", "123", "x@broadcast", "a b@lid"]) {
      expect(
        CreateApiTokenDTOSchema.safeParse({
          ...valid,
          allowedRecipients: [recipient],
        }).success,
      ).toBe(false);
    }
  });

  it.each<Record<string, unknown>>([
    { name: " " },
    { name: "x".repeat(61) },
    { scopes: [] },
    { scopes: ["admin"] },
    { deviceIds: ["not-a-uuid"] },
    { deviceIds: undefined },
    // One device per token: none, or two, is refused.
    { deviceIds: [] },
    {
      deviceIds: [
        "7c9e6679-7425-40de-944b-e07fc1f90ae7",
        "16fd2706-8baf-433b-82eb-8c7fada847da",
      ],
    },
    { recipientRule: undefined },
    { recipientRule: "friends" },
    { allowMediaUrls: "true" },
    { allowMediaUrls: undefined },
    { accountId: "someone-else" },
  ])("refuses %j", (change) => {
    expect(
      CreateApiTokenDTOSchema.safeParse({ ...valid, ...change }).success,
    ).toBe(false);
  });

  it("defaults the recipient list to none: the rule alone decides", () => {
    const { allowedRecipients } = CreateApiTokenDTOSchema.parse({
      ...valid,
      allowedRecipients: undefined,
    });
    expect(allowedRecipients).toEqual([]);
  });

  it("removes duplicates", () => {
    expect(
      CreateApiTokenDTOSchema.parse({ ...valid, scopes: ["read", "read"] })
        .scopes,
    ).toEqual(["read"]);
  });

  it("accepts exactly the body the shared contract declares", () => {
    expectTypeOf<
      z.input<typeof CreateApiTokenDTOSchema>
    >().toEqualTypeOf<CreateApiTokenRequestDTO>();
  });
});
