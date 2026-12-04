import { isKeyInUse, KeyInUseError } from "./send-key";

describe("isKeyInUse", () => {
  it("is true for the error that undoes the transaction", () => {
    expect(isKeyInUse(new KeyInUseError())).toBe(true);
  });

  it("is true for the unique index that stopped a concurrent send", () => {
    expect(
      isKeyInUse(Object.assign(new Error("unique"), { code: "P2002" })),
    ).toBe(true);
  });

  it("is false for anything else", () => {
    expect(isKeyInUse(new Error("boom"))).toBe(false);
    expect(isKeyInUse(Object.assign(new Error("fk"), { code: "P2003" }))).toBe(
      false,
    );
    expect(isKeyInUse(null)).toBe(false);
    expect(isKeyInUse(undefined)).toBe(false);
  });
});
