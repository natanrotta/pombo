import type { Request } from "express";
import { readUpload } from "./file-transfer";

const named = (header: string | undefined) =>
  readUpload({
    header: (name: string) =>
      ({ "x-file-name": header, "content-length": "10" })[name.toLowerCase()],
  } as unknown as Request).fileName;

describe("readUpload", () => {
  it("decodes the name the client gave", () => {
    expect(named(encodeURIComponent("relatório 1.pdf"))).toBe(
      "relatório 1.pdf",
    );
  });

  it.each([
    ["a NUL", "a%00b.pdf", "ab.pdf"],
    ["a right-to-left override", "invoice-%E2%80%AEfdp.exe", "invoice-fdp.exe"],
    ["a path", "..%2F..%2Fetc%5Cpasswd", "....etcpasswd"],
    ["a line break", "a%0D%0Ab.pdf", "ab.pdf"],
  ])("drops %s", (_, header, expected) => {
    expect(named(header)).toBe(expected);
  });

  it("names a file that has no name left", () => {
    expect(named(undefined)).toBe("file");
    expect(named("%E2%80%AE%00")).toBe("file");
  });

  it("refuses a name that is not URL-encoded", () => {
    expect(() => named("%E0%A4%A")).toThrow("must be URL-encoded");
  });
});
