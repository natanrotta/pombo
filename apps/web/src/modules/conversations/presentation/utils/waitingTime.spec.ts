import { describe, expect, it } from "vitest";
import i18n from "@/shared/i18n";
import { waitingTime } from "./waitingTime";

const t = i18n.getFixedT("pt-BR", "conversations");
const NOW = Date.parse("2026-01-10T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

describe("waitingTime", () => {
  it.each([
    [0, "1 min"],
    [12, "12 min"],
    [59, "59 min"],
    [60, "1 h"],
    [23 * 60 + 59, "23 h"],
    [24 * 60, "1 dia"],
    [3 * 24 * 60 + 5, "3 dias"],
  ])("after %i minutes says %s", (minutes, text) => {
    expect(waitingTime(ago(minutes), NOW, t)).toBe(text);
  });

  it("never counts less than a minute, even ahead of the clock", () => {
    expect(waitingTime(ago(-5), NOW, t)).toBe("1 min");
  });
});
