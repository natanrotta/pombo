import { describe, expect, it } from "vitest";
import type { Tag } from "@/modules/contacts/domain/entities/Contact";
import { filterTags, sameTagIds, visibleTags } from "./contactTags";

const tag = (id: string, label: string): Tag => ({ id, label, color: "blue" });
const TAGS = [tag("1", "Clientes"), tag("2", "Promoção"), tag("3", "VIP")];

describe("contactTags", () => {
  it("shows two tags and counts the rest", () => {
    expect(visibleTags(TAGS)).toEqual({ shown: TAGS.slice(0, 2), hidden: 1 });
    expect(visibleTags(TAGS.slice(0, 1))).toEqual({
      shown: TAGS.slice(0, 1),
      hidden: 0,
    });
    expect(visibleTags([])).toEqual({ shown: [], hidden: 0 });
  });

  it("finds a tag ignoring case and accents", () => {
    expect(filterTags(TAGS, "promo")).toEqual([TAGS[1]]);
    expect(filterTags(TAGS, " PROMOÇÃO ")).toEqual([TAGS[1]]);
    expect(filterTags(TAGS, "")).toEqual(TAGS);
  });

  it("compares two sets of ids in any order", () => {
    expect(sameTagIds(["1", "2"], ["2", "1"])).toBe(true);
    expect(sameTagIds(["1"], ["1", "2"])).toBe(false);
    expect(sameTagIds([], [])).toBe(true);
  });
});
