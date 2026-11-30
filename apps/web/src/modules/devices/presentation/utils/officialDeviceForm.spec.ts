import { describe, expect, it } from "vitest";
import {
  officialDeviceValidators,
  toRegisterInput,
  type OfficialDeviceForm,
} from "./officialDeviceForm";

const digits = (length: number) => "1".repeat(length);
const text = (length: number) => "a".repeat(length);

const FORM: OfficialDeviceForm = {
  name: " Loja ",
  token: ` ${text(20)}\n`,
  businessId: " 100100 ",
  phoneId: "200200 ",
};

describe("officialDeviceValidators", () => {
  it.each<[keyof OfficialDeviceForm, string, string | null]>([
    ["name", "  ", "required"],
    ["name", ` ${text(100)} `, null],
    ["name", text(101), "nameTooLong"],
    ["token", " ", "required"],
    ["token", ` ${text(19)} `, "notAToken"],
    ["token", ` ${text(20)}\n`, null],
    ["token", text(1000), null],
    ["token", text(1001), "notAToken"],
    ["token", `${text(20)} ${text(20)}`, "notAToken"],
    ["businessId", "", "required"],
    ["businessId", digits(4), "notAnId"],
    ["businessId", ` ${digits(5)} `, null],
    ["phoneId", digits(25), null],
    ["phoneId", digits(26), "notAnId"],
    ["phoneId", "+55 11 99999", "notAnId"],
  ])("%s: '%s' → %s", (field, value, problem) => {
    expect(officialDeviceValidators[field]?.(value, FORM)).toBe(problem);
  });
});

it("sends what was checked, without the spaces around", () => {
  expect(toRegisterInput(FORM)).toEqual({
    name: "Loja",
    token: text(20),
    businessId: "100100",
    phoneId: "200200",
  });
});
