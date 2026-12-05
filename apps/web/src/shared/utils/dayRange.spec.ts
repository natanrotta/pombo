import { describe, expect, it } from "vitest";
import {
  dayOf,
  dayRangeOf,
  endOfDay,
  parseDay,
  startOfDay,
} from "./dayRange";

describe("dayRange", () => {
  it("takes only real days", () => {
    expect(parseDay("2026-02-28")).toBe("2026-02-28");
    expect(parseDay("2026-02-31")).toBeNull();
    expect(parseDay("03/12/2026")).toBeNull();
    expect(parseDay(null)).toBeNull();
  });

  it("writes the day of a moment in the browser's zone", () => {
    expect(dayOf(new Date(2026, 11, 3, 23, 59))).toBe("2026-12-03");
  });

  it("bounds a day at the browser's midnights", () => {
    expect(startOfDay("2026-12-03")).toEqual(new Date(2026, 11, 3));
    expect(endOfDay("2026-12-03")).toEqual(
      new Date(new Date(2026, 11, 4).getTime() - 1),
    );
  });

  it("takes a range whole, either side open, in any order", () => {
    const first = new Date(2026, 10, 1).toISOString();
    const last = new Date(new Date(2026, 10, 16).getTime() - 1).toISOString();
    expect(dayRangeOf("2026-11-01", "2026-11-15")).toEqual({
      from: first,
      to: last,
    });
    expect(dayRangeOf("2026-11-15", "2026-11-01")).toEqual({
      from: first,
      to: last,
    });
    expect(dayRangeOf("2026-11-01", null)).toEqual({ from: first, to: null });
    expect(dayRangeOf(null, null)).toEqual({ from: null, to: null });
  });
});
