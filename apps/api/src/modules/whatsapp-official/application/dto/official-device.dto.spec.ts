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

const valid = {
  name: "Loja",
  token: "EAAG".padEnd(40, "x"),
  businessId: "102290129340398",
  phoneId: "106540352242922",
};

describe("UpdateOfficialCredentialsDTOSchema", () => {
  const { token } = valid;

  it("has what a new login gave, and nothing else", () => {
    expect(
      UpdateOfficialCredentialsDTOSchema.parse({ accessToken: token }),
    ).toEqual({ accessToken: token });
    for (const body of [
      {},
      // A token typed by hand is no longer taken.
      { token },
      { accessToken: "short" },
      { accessToken: token, phoneId: "12345" },
      { token, accessToken: token },
      { accessToken: "a b".repeat(10) },
    ]) {
      expect(UpdateOfficialCredentialsDTOSchema.safeParse(body).success).toBe(
        false,
      );
    }
  });
});

describe("OfficialSignupDTOSchema", () => {
  const number = { name: "Loja", businessId: "100200", phoneId: "300400" };
  const grant = "x".repeat(40);

  it("needs the user's token of the login, and takes nothing else", () => {
    expect(
      OfficialSignupDTOSchema.safeParse({ ...number, accessToken: grant })
        .success,
    ).toBe(true);
    expect(
      OfficialSignupDTOSchema.safeParse({ ...number, code: grant }).success,
    ).toBe(false);
    expect(OfficialSignupDTOSchema.safeParse(number).success).toBe(false);
  });

  it("refuses ids that are not Meta's", () => {
    expect(
      OfficialSignupDTOSchema.safeParse({
        ...number,
        phoneId: "abc",
        accessToken: grant,
      }).success,
    ).toBe(false);
  });

  it("the list of numbers needs a token without spaces", () => {
    expect(
      ListSignupNumbersDTOSchema.safeParse({ accessToken: grant }).success,
    ).toBe(true);
    expect(
      ListSignupNumbersDTOSchema.safeParse({ accessToken: "a b".repeat(10) })
        .success,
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
