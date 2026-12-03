import type { z } from "zod";
import type {
  ListSignupNumbersRequestDTO,
  OfficialSignupRequestDTO,
  UpdateOfficialCredentialsRequestDTO,
} from "@pingo/shared-types";
import {
  ListSignupNumbersDTOSchema,
  OfficialSignupDTOSchema,
  UpdateOfficialCredentialsDTOSchema,
} from "./official-device.dto";

const valid = { token: "EAAG".padEnd(40, "x") };

describe("UpdateOfficialCredentialsDTOSchema", () => {
  const { token } = valid;

  it("only has a token", () => {
    expect(UpdateOfficialCredentialsDTOSchema.parse({ token })).toEqual({
      token,
    });
    for (const body of [{}, { token: "short" }, { token, phoneId: "12345" }]) {
      expect(UpdateOfficialCredentialsDTOSchema.safeParse(body).success).toBe(
        false,
      );
    }
  });
});

describe("OfficialSignupDTOSchema", () => {
  const number = { name: "Loja", businessId: "100200", phoneId: "300400" };
  const grant = "x".repeat(40);

  const signupId = "4b0e5c1e-8f9a-4d3b-9c2e-1a2b3c4d5e6f";

  it("takes the login's code or the signupId of the listing, never both or none", () => {
    expect(
      OfficialSignupDTOSchema.safeParse({ ...number, code: grant }).success,
    ).toBe(true);
    expect(
      OfficialSignupDTOSchema.safeParse({ ...number, signupId }).success,
    ).toBe(true);
    expect(
      OfficialSignupDTOSchema.safeParse({ ...number, signupId: "abc" }).success,
    ).toBe(false);
    expect(
      OfficialSignupDTOSchema.safeParse({ ...number, code: grant, signupId })
        .success,
    ).toBe(false);
    expect(
      OfficialSignupDTOSchema.safeParse({ ...number, accessToken: grant })
        .success,
    ).toBe(false);
    expect(OfficialSignupDTOSchema.safeParse(number).success).toBe(false);
  });

  it("refuses ids that are not Meta's", () => {
    expect(
      OfficialSignupDTOSchema.safeParse({
        ...number,
        phoneId: "abc",
        code: grant,
      }).success,
    ).toBe(false);
  });

  it("the list of numbers needs the login's code, without spaces", () => {
    expect(ListSignupNumbersDTOSchema.safeParse({ code: grant }).success).toBe(
      true,
    );
    expect(
      ListSignupNumbersDTOSchema.safeParse({ code: "a b".repeat(10) }).success,
    ).toBe(false);
    expect(
      ListSignupNumbersDTOSchema.safeParse({ accessToken: grant }).success,
    ).toBe(false);
  });
});

describe("official device DTOs ↔ @pingo/shared-types", () => {
  it("accept exactly the bodies the shared contract declares", () => {
    // Type-level — enforced by `yarn type-check`.
    expectTypeOf<
      z.input<typeof UpdateOfficialCredentialsDTOSchema>
    >().toEqualTypeOf<UpdateOfficialCredentialsRequestDTO>();
    expectTypeOf<
      z.input<typeof ListSignupNumbersDTOSchema>
    >().toEqualTypeOf<ListSignupNumbersRequestDTO>();
    expectTypeOf<
      z.input<typeof OfficialSignupDTOSchema>
    >().toEqualTypeOf<OfficialSignupRequestDTO>();
  });
});
