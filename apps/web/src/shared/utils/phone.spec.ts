import { describe, expect, it } from "vitest";
import {
  compactPhone,
  formatFullPhone,
  formatPhoneDisplay,
  maskPhone,
  maskPhoneBr,
  toInternationalDigits,
  unformatPhone,
} from "./phone";

describe("unformatPhone", () => {
  it("strips every non-digit character", () => {
    expect(unformatPhone("(11) 98765-4321")).toBe("11987654321");
    expect(unformatPhone("+55 11 98765-4321")).toBe("5511987654321");
  });
});

describe("maskPhoneBr", () => {
  it("formats an 11-digit Brazilian mobile as (XX) XXXXX-XXXX", () => {
    expect(maskPhoneBr("11987654321")).toBe("(11) 98765-4321");
  });

  it("formats a 10-digit Brazilian landline as (XX) XXXX-XXXX", () => {
    expect(maskPhoneBr("1133334444")).toBe("(11) 3333-4444");
  });

  it("prefixes with +55 when the country code is part of the input", () => {
    expect(maskPhoneBr("5511987654321")).toBe("+55 (11) 98765-4321");
  });

  it("returns raw digits when length exceeds Brazilian-mobile range", () => {
    expect(maskPhoneBr("123456789012345")).toBe("123456789012345");
  });

  it("applies a progressive mask while the user is typing", () => {
    expect(maskPhoneBr("1")).toBe("1");
    expect(maskPhoneBr("11")).toBe("11");
    expect(maskPhoneBr("119")).toBe("(11) 9");
    expect(maskPhoneBr("11987")).toBe("(11) 987");
    expect(maskPhoneBr("1198765")).toBe("(11) 9876-5");
  });
});

describe("formatPhoneDisplay", () => {
  it("only reformats fully-typed numbers", () => {
    expect(formatPhoneDisplay("11987654321")).toBe("(11) 98765-4321");
    expect(formatPhoneDisplay("1133334444")).toBe("(11) 3333-4444");
    expect(formatPhoneDisplay("119")).toBe("119");
  });

  it("returns an empty string for empty input", () => {
    expect(formatPhoneDisplay("")).toBe("");
  });
});

describe("toInternationalDigits", () => {
  it.each([
    ["(11) 99999-8888", "5511999998888"],
    ["(21) 2555-0123", "552125550123"],
    // The area code 55, from Brazil.
    ["(55) 99999-8888", "5555999998888"],
    ["+55 (11) 99999-8888", "5511999998888"],
    ["5511999998888", "5511999998888"],
  ])("reads %s as Brazilian", (typed, digits) => {
    expect(toInternationalDigits(typed)).toBe(digits);
  });

  it.each([
    // Without the +, each of these fits a Brazilian number.
    ["+34 912 345 678", "34912345678"],
    [" +47 22 34 56 78", "4722345678"],
    ["+1 (212) 555-0123", "12125550123"],
  ])("a leading + always means international: %s", (typed, digits) => {
    expect(toInternationalDigits(typed)).toBe(digits);
    // Also after it was saved and chosen again.
    expect(toInternationalDigits(maskPhone(compactPhone(typed)))).toBe(digits);
  });
});

describe("formatFullPhone", () => {
  it("keeps the look of the Brazilian numbers", () => {
    for (const digits of ["5511987654321", "551133334444"]) {
      expect(formatFullPhone(digits)).toBe(formatPhoneDisplay(digits));
    }
    expect(formatFullPhone("5511987654321")).toBe("+55 (11) 98765-4321");
  });

  it("never reads another country as Brazil", () => {
    expect(formatFullPhone("12125550123")).toBe("+1 212 555 0123");
    expect(formatFullPhone("34912345678")).toBe("+34 912 34 56 78");
    expect(formatPhoneDisplay("+34912345678")).toBe("+34 912 34 56 78");
    // Not a country: still never masked.
    expect(formatFullPhone("99999999999")).toMatch(/^\+999/);
    expect(formatFullPhone("")).toBe("");
  });
});

it("maskPhone leaves what starts with + as it was typed", () => {
  expect(maskPhone("+1 212")).toBe("+1 212");
  expect(maskPhone("11987654321")).toBe(maskPhoneBr("11987654321"));
});
