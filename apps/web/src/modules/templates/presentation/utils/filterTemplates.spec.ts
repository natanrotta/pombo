import { describe, expect, it } from "vitest";
import { makeTemplate } from "@/test/factories";
import { filterTemplates, optionsOf } from "./filterTemplates";

const templates = [
  makeTemplate({ id: "a", name: "promo_natal", body: "Promoção de Natal" }),
  makeTemplate({
    id: "b",
    name: "pedido",
    language: "en_US",
    category: "MARKETING",
    status: "PAUSED",
  }),
];
const ALL = { search: "", status: "", language: "", category: "" };
const idsFor = (filters: Partial<typeof ALL>) =>
  filterTemplates(templates, { ...ALL, ...filters }).map(({ id }) => id);

describe("filterTemplates", () => {
  it("searches the name and the text, without accents", () => {
    expect(idsFor({})).toEqual(["a", "b"]);
    expect(idsFor({ search: " PROMOCAO " })).toEqual(["a"]);
    expect(idsFor({ search: "pedido" })).toEqual(["b"]);
  });

  it("combines the filters", () => {
    expect(idsFor({ status: "PAUSED" })).toEqual(["b"]);
    expect(idsFor({ status: "PAUSED", language: "pt_BR" })).toEqual([]);
    expect(idsFor({ category: "UTILITY" })).toEqual(["a"]);
  });

  it("offers only the values that exist", () => {
    expect(optionsOf(templates, "language")).toEqual(["en_US", "pt_BR"]);
  });
});
