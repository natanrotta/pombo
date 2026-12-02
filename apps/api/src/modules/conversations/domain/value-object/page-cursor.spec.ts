import { decodeCursor, encodeCursor } from "./page-cursor";

describe("page cursor", () => {
  it("goes and comes back", () => {
    const position = {
      at: new Date("2026-12-03T12:00:00.123Z"),
      id: "0b6f6b8e-6a4e-4b8c-9a55-1d7c2e6f0a11",
    };
    expect(decodeCursor(encodeCursor(position))).toEqual(position);
  });

  it.each(["", "abc", "123", "x_id", "1_2_3"])(
    "refuses %j as a bad request",
    (value) => {
      expect(() => decodeCursor(value)).toThrow(
        expect.objectContaining({ statusCode: 400 }),
      );
    },
  );
});
