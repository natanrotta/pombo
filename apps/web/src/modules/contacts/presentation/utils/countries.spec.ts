import { describe, expect, it } from "vitest";
import { countryOptions } from "./countries";

describe("countryOptions", () => {
  it("names each country with its code, the default first", () => {
    const options = countryOptions("pt-BR", "BR");
    expect(options[0]).toEqual({ value: "BR", label: "Brasil (+55)" });
    expect(options).toContainEqual({
      value: "PT",
      label: "Portugal (+351)",
    });
    const rest = options.slice(1).map(({ label }) => label);
    expect(rest).toEqual(
      [...rest].sort(new Intl.Collator("pt-BR").compare),
    );
  });

  it("follows the user's language", () => {
    expect(countryOptions("en", "BR")).toContainEqual({
      value: "DE",
      label: "Germany (+49)",
    });
  });
});
