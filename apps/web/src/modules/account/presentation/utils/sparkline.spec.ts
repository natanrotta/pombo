import { describe, expect, it } from "vitest";
import { sparklinePaths } from "./sparkline";

describe("sparklinePaths", () => {
  it("spreads the values from edge to edge, the highest near the top", () => {
    const { line, area } = sparklinePaths([0, 5, 10], 300, 72);
    expect(line).toBe("M0,70 L150,36 L300,2");
    expect(area).toBe("M0,70 L150,36 L300,2 L300,72 L0,72 Z");
  });

  it("lays a day with no request along the bottom", () => {
    expect(sparklinePaths([0, 0], 100, 40).line).toBe("M0,38 L100,38");
  });

  it("draws one value as a flat line, and nothing for none", () => {
    expect(sparklinePaths([3], 100, 40).line).toBe("M0,2 L100,2");
    expect(sparklinePaths([], 100, 40)).toEqual({ line: "", area: "" });
  });
});
