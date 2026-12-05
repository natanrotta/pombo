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

  it("has what a new login gave, a code or a token, and nothing else", () => {
    expect(UpdateOfficialCredentialsDTOSchema.parse({ code: token })).toEqual({
      code: token,
    });
    expect(
      UpdateOfficialCredentialsDTOSchema.parse({ accessToken: token }),
    ).toEqual({ accessToken: token });
    for (const body of [
      {},
      { token },
      { code: token, accessToken: token },
      { accessToken: "a b".repeat(10) },
      { code: "short" },
      { code: token, phoneId: "12345" },
      { code: "a b".repeat(10) },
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

  const signupId = "4b0e5c1e-8f9a-4d3b-9c2e-1a2b3c4d5e6f";

  it("takes the login's code or the signupId of the listing, never both", () => {
    for (const body of [
      { ...number, code: grant },
      { ...number, signupId },
    ]) {
      expect(OfficialSignupDTOSchema.safeParse(body).success).toBe(true);
    }
    for (const body of [
      number,
      { ...number, code: grant, signupId },
      { ...number, accessToken: grant },
      { ...number, signupId: "short" },
      { ...number, code: "a b".repeat(10) },
    ]) {
      expect(OfficialSignupDTOSchema.safeParse(body).success).toBe(false);
    }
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

  it("the list of numbers needs what the login gave, without spaces", () => {
    for (const body of [{ code: grant }, { accessToken: grant }]) {
      expect(ListSignupNumbersDTOSchema.safeParse(body).success).toBe(true);
    }
    for (const body of [
      { code: "a b".repeat(10) },
      { code: grant, accessToken: grant },
      { token: grant },
    ]) {
      expect(ListSignupNumbersDTOSchema.safeParse(body).success).toBe(false);
    }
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
