import { describe, expect, it } from "vitest";
import { makeTemplate } from "@/test/factories";
import { searchTemplates } from "./filterTemplates";

const templates = [
  makeTemplate({ id: "a", name: "promo_natal", body: "Promoção de Natal" }),
  makeTemplate({ id: "b", name: "pedido", header: "Seu pedido" }),
];
const idsFor = (search: string) =>
  searchTemplates(templates, search).map(({ id }) => id);

describe("searchTemplates", () => {
  it("searches the name, the header and the text, without accents", () => {
    expect(idsFor("")).toEqual(["a", "b"]);
    expect(idsFor(" PROMOCAO ")).toEqual(["a"]);
    expect(idsFor("seu pedido")).toEqual(["b"]);
    expect(idsFor("nada")).toEqual([]);
  });
});
