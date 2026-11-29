import { pathOnly } from "./path-only";

describe("pathOnly", () => {
  it("drops the query string", () => {
    expect(pathOnly("/api/devices?search=Ana")).toBe("/api/devices");
  });

  it("hides a token pasted into the URL together with its header", () => {
    expect(
      pathOnly("/api/mcp%20Authorization:%20Bearer%20pgo_0123456789abcdef"),
    ).toBe("/api/mcp%20Authorization:%20Bearer%20[REDACTED]");
  });
});
