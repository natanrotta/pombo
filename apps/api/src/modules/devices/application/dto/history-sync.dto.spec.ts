import { ListHistorySyncsQuerySchema } from "./history-sync.dto";

describe("ListHistorySyncsQuerySchema", () => {
  it("reads active as a boolean, false when absent", () => {
    expect(ListHistorySyncsQuerySchema.parse({ active: "true" })).toEqual({
      active: true,
    });
    expect(ListHistorySyncsQuerySchema.parse({ active: "false" })).toEqual({
      active: false,
    });
    expect(ListHistorySyncsQuerySchema.parse({})).toEqual({ active: false });
  });

  it.each([{ active: "yes" }, { active: "1" }, { deviceId: "x" }])(
    "refuses %o",
    (query) => {
      expect(ListHistorySyncsQuerySchema.safeParse(query).success).toBe(false);
    },
  );
});
