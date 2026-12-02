import { describe, expect, it } from "vitest";
import { commentBudget, messageBudget, utf8Bytes } from "./instagramText";

describe("utf8Bytes", () => {
  it("counts bytes, not characters", () => {
    expect(utf8Bytes("oi")).toBe(2);
    expect(utf8Bytes("ção")).toBe(5);
    expect(utf8Bytes("👍")).toBe(4);
  });
});

describe("messageBudget", () => {
  it("is over at 1001 bytes, also when it has fewer characters", () => {
    expect(messageBudget("a".repeat(1000)).isOver).toBe(false);
    const emojis = "👍".repeat(251);
    expect([...emojis]).toHaveLength(251);
    expect(messageBudget(emojis)).toEqual({
      used: 1004,
      max: 1000,
      isOver: true,
      unit: "bytes",
    });
  });

  it("ignores the spaces around, as the API does", () => {
    expect(messageBudget("  oi \n").used).toBe(2);
  });
});

describe("commentBudget", () => {
  it("counts characters up to 2200, as the API does", () => {
    expect(commentBudget("a".repeat(2200)).isOver).toBe(false);
    expect(commentBudget("👍".repeat(1101)).isOver).toBe(true);
    expect(commentBudget("a".repeat(2201))).toMatchObject({
      used: 2201,
      isOver: true,
      unit: "characters",
    });
  });
});
