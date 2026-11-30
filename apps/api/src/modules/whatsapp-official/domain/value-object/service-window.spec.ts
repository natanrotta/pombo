import { hasWindow } from "./service-window";

describe("hasWindow", () => {
  const now = new Date("2025-01-01T12:00:00Z");
  const after = (ms: number): Date => new Date(now.getTime() + ms);

  it("is closed while the person never wrote", () => {
    expect(hasWindow(null, now)).toBe(false);
  });

  it.each([
    ["long ago", -3_600_000, false],
    ["right now", 0, false],
    ["too soon for a message to reach Meta", 60_000, false],
    ["just after that", 60_001, true],
    ["in a day", 86_400_000, true],
  ])("ends %s", (_name, ms, isOpen) => {
    expect(hasWindow(after(ms), now)).toBe(isOpen);
  });
});
