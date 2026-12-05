import { describe, expect, it } from "vitest";
import { batchesOf } from "./batches";

describe("batchesOf", () => {
  it("splits in order, the last run shorter", () => {
    expect(batchesOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batchesOf([1, 2], 500)).toEqual([[1, 2]]);
    expect(batchesOf([], 500)).toEqual([]);
  });
});
