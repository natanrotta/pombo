import {
  API_TOKEN_RECIPIENT_RULES,
  type ApiTokenRecipientRule,
} from "@pingo/shared-types";
import { api_token_recipient_rule } from "@generated/prisma/enums";

describe("ApiTokenRecipientRule wire contract", () => {
  it("matches the Prisma api_token_recipient_rule enum", () => {
    expect([...API_TOKEN_RECIPIENT_RULES].sort()).toEqual(
      Object.values(api_token_recipient_rule).sort(),
    );
    expectTypeOf<ApiTokenRecipientRule>().toEqualTypeOf<api_token_recipient_rule>();
  });
});
