import { expect, it } from "vitest";
import { makeInteraction } from "@/test/factories";
import { replaceInteraction } from "./replaceInteraction";

const data = {
  pages: [
    { interactions: [makeInteraction({ id: "a" })], nextBefore: "x" },
    { interactions: [makeInteraction({ id: "b" })], nextBefore: null },
  ],
  pageParams: [undefined, "x"],
};

it("replaces the interaction in its page only", () => {
  const updated = makeInteraction({ id: "b", isHidden: true });
  const next = replaceInteraction(data, updated);
  expect(next?.pages[1].interactions[0]).toBe(updated);
  expect(next?.pages[0]).toBe(data.pages[0]);
});

it("keeps the same data when it is not there", () => {
  expect(replaceInteraction(data, makeInteraction({ id: "z" }))).toBe(data);
  expect(replaceInteraction(undefined, makeInteraction())).toBeUndefined();
});
