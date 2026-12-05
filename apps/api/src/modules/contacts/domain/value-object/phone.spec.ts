import { parsePhone, phoneFromE164 } from "./phone";

describe("parsePhone", () => {
  it("reads a number in any mask as Brazilian by default", () => {
    for (const typed of [
      "(48) 99102-3381",
      "48 991023381",
      "+55 48 99102-3381",
    ]) {
      expect(parsePhone(typed)).toEqual({
        e164: "+5548991023381",
        country: "BR",
        callingCode: "55",
        nationalNumber: "48991023381",
      });
    }
  });

  it("keeps the country a number carries with its +", () => {
    expect(parsePhone("+1 650 253 0000")?.country).toBe("US");
    expect(parsePhone("+1 650 253 0000", "PT")?.e164).toBe("+16502530000");
  });

  it("reads a number in the country given", () => {
    expect(parsePhone("912 345 678", "pt")?.e164).toBe("+351912345678");
  });

  it.each(["", "abc", "123", "+55 48 9"])("refuses %j", (typed) => {
    expect(parsePhone(typed)).toBeNull();
  });

  it("refuses a country that does not exist", () => {
    expect(parsePhone("48991023381", "XX")).toBeNull();
  });
});

describe("phoneFromE164", () => {
  it("gives the region back from the digits", () => {
    expect(phoneFromE164("+5548991023381")).toEqual({
      e164: "+5548991023381",
      country: "BR",
      callingCode: "55",
      nationalNumber: "48991023381",
    });
  });
});
