import { makeTag } from "@modules/contacts/test/contact.factory";
import { tagWithCountToJSON } from "./tag.entity";

describe("Tag", () => {
  it("serializes without its account", () => {
    expect(makeTag().toJSON()).toEqual({
      id: "tag-1",
      label: "Lead",
      color: "blue",
    });
  });

  it("serializes with its count", () => {
    expect(tagWithCountToJSON({ tag: makeTag(), contactCount: 3 })).toEqual({
      id: "tag-1",
      label: "Lead",
      color: "blue",
      contactCount: 3,
    });
  });
});
