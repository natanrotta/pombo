import { describe, expect, it } from "vitest";
import i18n from "@/shared/i18n";
import { dayKey, dayLabel, listDate } from "./chatDates";

const t = i18n.getFixedT("pt-BR", "conversations") as (key: string) => string;
/** A Thursday, in the local time zone, as the functions use. */
const NOW = new Date(2026, 0, 15, 14, 0);
const at = (day: number, hour = 9, minute = 5) =>
  new Date(2026, 0, day, hour, minute).toISOString();

describe("chatDates", () => {
  it("names the recent days, as WhatsApp does", () => {
    expect(dayLabel(at(15, 0, 1), t, NOW)).toBe("Hoje");
    expect(dayLabel(at(14, 23, 59), t, NOW)).toBe("Ontem");
    expect(dayLabel(at(12), t, NOW)).toBe("segunda-feira");
    expect(dayLabel(at(8), t, NOW)).toBe("08 de janeiro de 2026");
  });

  it("the list shows the time only for today", () => {
    expect(listDate(at(15), t, NOW)).toBe("09:05");
    expect(listDate(at(14), t, NOW)).toBe("Ontem");
    expect(listDate(at(9), t, NOW)).toBe("sexta-feira");
    expect(listDate(at(8), t, NOW)).toBe("08/01/2026");
  });

  it("groups by local day", () => {
    expect(dayKey(at(15, 0, 1))).toBe(dayKey(at(15, 23, 59)));
    expect(dayKey(at(15))).not.toBe(dayKey(at(14)));
  });
});
