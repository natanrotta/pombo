import { describe, expect, it } from "vitest";
import { parseWhatsAppText, type TextNode } from "./parseWhatsAppText";

const bold = (...children: TextNode[]): TextNode => ({
  mark: "bold",
  children,
});
const italic = (...children: TextNode[]): TextNode => ({
  mark: "italic",
  children,
});

describe("parseWhatsAppText", () => {
  it("reads each kind of formatting", () => {
    expect(parseWhatsAppText("*Negrito*, _itálico_ e ~riscado~.")).toEqual([
      bold("Negrito"),
      ", ",
      italic("itálico"),
      " e ",
      { mark: "strike", children: ["riscado"] },
      ".",
    ]);
  });

  it("reads one inside another", () => {
    expect(parseWhatsAppText("*a _b_ c*")).toEqual([
      bold("a ", italic("b"), " c"),
    ]);
  });

  it.each([
    "snake_case_name",
    "2*3*4",
    "* item",
    "*a *",
    "**",
    "*a\nb*",
    "a * b * c",
  ])("leaves %j as it is", (text) => {
    expect(parseWhatsAppText(text).join("")).toBe(text);
  });

  it("does not format code, and an open fence is text", () => {
    expect(parseWhatsAppText("a ```*b*\n_c_``` d")).toEqual([
      "a ",
      { mark: "code", children: ["*b*\n_c_"] },
      " d",
    ]);
    expect(parseWhatsAppText("```a").join("")).toBe("```a");
  });

  it("keeps markup as plain text", () => {
    expect(parseWhatsAppText("*<b>x</b>*")).toEqual([bold("<b>x</b>")]);
  });

  it("a hostile message does not freeze the page", () => {
    const startedAt = performance.now();
    for (const text of ["*a ", "_a ", "*a _a ~a ", "```"]) {
      parseWhatsAppText(text.repeat(20_000));
    }
    expect(performance.now() - startedAt).toBeLessThan(2_000);
  });
});
