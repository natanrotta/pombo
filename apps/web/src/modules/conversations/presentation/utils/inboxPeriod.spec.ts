import { describe, expect, it } from "vitest";
import { dayOf, isInboxPeriod, parseDay, rangeOf } from "./inboxPeriod";

const NOW = new Date(2026, 11, 3, 15, 30);

describe("inboxPeriod", () => {
  it("knows its periods", () => {
    expect(isInboxPeriod("today")).toBe(true);
    expect(isInboxPeriod("custom")).toBe(true);
    expect(isInboxPeriod("90d")).toBe(false);
    expect(isInboxPeriod(null)).toBe(false);
  });

  it("takes only real days", () => {
    expect(parseDay("2026-02-28")).toBe("2026-02-28");
    expect(parseDay("2026-02-31")).toBeNull();
    expect(parseDay("03/12/2026")).toBeNull();
    expect(parseDay(null)).toBeNull();
    expect(dayOf(NOW)).toBe("2026-12-03");
  });

  it("has no range without a period", () => {
    expect(rangeOf(null, null, null, NOW)).toEqual({ from: null, to: null });
  });

  it("starts each preset at a midnight, today counted", () => {
    expect(rangeOf("today", null, null, NOW).from).toBe(
      new Date(2026, 11, 3).toISOString(),
    );
    expect(rangeOf("30d", null, null, NOW)).toEqual({
      from: new Date(2026, 10, 4).toISOString(),
      to: null,
    });
  });

  it("takes a custom range whole, either side open, in any order", () => {
    const first = new Date(2026, 10, 1).toISOString();
    const last = new Date(new Date(2026, 10, 16).getTime() - 1).toISOString();
    expect(rangeOf("custom", "2026-11-01", "2026-11-15", NOW)).toEqual({
      from: first,
      to: last,
    });
    expect(rangeOf("custom", "2026-11-15", "2026-11-01", NOW)).toEqual({
      from: first,
      to: last,
    });
    expect(rangeOf("custom", "2026-11-01", null, NOW)).toEqual({
      from: first,
      to: null,
    });
  });
});
