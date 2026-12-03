import { describe, expect, it } from "vitest";
import { rowMenuPlacement } from "./menuPlacement";

describe("rowMenuPlacement", () => {
  it("opens upward on the last two rows of a longer list", () => {
    expect(
      Array.from({ length: 5 }, (_, index) => rowMenuPlacement(index, 5)),
    ).toEqual(["bottom-end", "bottom-end", "bottom-end", "top-end", "top-end"]);
  });

  it("opens downward when the list is too short to run out of room", () => {
    expect(rowMenuPlacement(0, 1)).toBe("bottom-end");
    expect(rowMenuPlacement(1, 2)).toBe("bottom-end");
  });

  it("opens upward on both rows of a list of three that are last", () => {
    expect(rowMenuPlacement(0, 3)).toBe("bottom-end");
    expect(rowMenuPlacement(1, 3)).toBe("top-end");
    expect(rowMenuPlacement(2, 3)).toBe("top-end");
  });
});
