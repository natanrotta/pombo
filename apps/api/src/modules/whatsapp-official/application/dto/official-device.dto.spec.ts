import type { z } from "zod";
import type {
  ListSignupNumbersRequestDTO,
  OfficialSignupRequestDTO,
  RegisterOfficialDeviceRequestDTO,
  UpdateOfficialCredentialsRequestDTO,
} from "@pingo/shared-types";
import {
  ListSignupNumbersDTOSchema,
  OfficialSignupDTOSchema,
  RegisterOfficialDeviceDTOSchema,
  UpdateOfficialCredentialsDTOSchema,
} from "./official-device.dto";

const valid = {
  name: "Loja",
  token: "EAAG".padEnd(40, "x"),
  businessId: "102290129340398",
  phoneId: "106540352242922",
};

const accepts = (overrides: object): boolean =>
  RegisterOfficialDeviceDTOSchema.safeParse({ ...valid, ...overrides }).success;

describe("RegisterOfficialDeviceDTOSchema", () => {
  it("accepts it, without the spaces around what was pasted", () => {
    expect(
      RegisterOfficialDeviceDTOSchema.parse({
        name: "  Loja ",
        token: ` ${valid.token}\n`,
        businessId: ` ${valid.businessId} `,
        phoneId: `${valid.phoneId}\t`,
      }),
    ).toEqual(valid);
  });

  it.each(["name", "token", "businessId", "phoneId"])("needs %s", (field) => {
    expect(accepts({ [field]: undefined })).toBe(false);
    expect(accepts({ [field]: "   " })).toBe(false);
  });

  it.each([
    ["name", "x".repeat(100), "x".repeat(101)],
    ["token", "x".repeat(20), "x".repeat(19)],
    ["token", "x".repeat(1000), "x".repeat(1001)],
    ["businessId", "1".repeat(5), "1".repeat(4)],
    ["phoneId", "1".repeat(25), "1".repeat(26)],
  ])("limits the size of %s", (field, good, bad) => {
    expect(accepts({ [field]: good })).toBe(true);
    expect(accepts({ [field]: bad })).toBe(false);
  });

  it.each([
    ["businessId", "12345/../me"],
    ["phoneId", "12345?fields=x"],
    ["businessId", 102290129340398],
    ["token", `${valid.token} ${valid.token}`],
    ["token", `${valid.token}\r\nX-Other: 1`],
  ])("refuses what could change the request: %s = %j", (field, value) => {
    expect(accepts({ [field]: value })).toBe(false);
  });

  it("refuses anything else", () => {
    expect(accepts({ accountId: "account-2" })).toBe(false);
  });
});

describe("UpdateOfficialCredentialsDTOSchema", () => {
  const { token } = valid;

  it("has a token, or what a new login gave, and nothing else", () => {
    expect(UpdateOfficialCredentialsDTOSchema.parse({ token })).toEqual({
      token,
    });
    expect(
      UpdateOfficialCredentialsDTOSchema.parse({ accessToken: token }),
    ).toEqual({ accessToken: token });
    for (const body of [
      {},
      { token: "short" },
      { token, phoneId: "12345" },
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
      z.input<typeof RegisterOfficialDeviceDTOSchema>
    >().toEqualTypeOf<RegisterOfficialDeviceRequestDTO>();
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
