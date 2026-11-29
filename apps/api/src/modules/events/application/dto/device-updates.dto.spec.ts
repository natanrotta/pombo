import { GetUpdatesQuerySchema } from "./device-updates.dto";

describe("GetUpdatesQuerySchema", () => {
  it("reads the query string, with defaults", () => {
    expect(GetUpdatesQuerySchema.parse({})).toEqual({
      limit: 50,
      waitSeconds: 0,
    });
    expect(
      GetUpdatesQuerySchema.parse({
        cursor: "0",
        limit: "10",
        waitSeconds: "20",
      }),
    ).toEqual({ cursor: 0, limit: 10, waitSeconds: 20 });
  });

  it.each([
    { cursor: "-1" },
    { cursor: "abc" },
    { limit: "0" },
    { limit: "101" },
    { waitSeconds: "21" },
  ])("refuses %j", (query) => {
    expect(GetUpdatesQuerySchema.safeParse(query).success).toBe(false);
  });
});
