import { describe, expect, it } from "vitest";
import { GUIDE_CLIENTS, guideSnippet } from "./connectionGuides";

describe("guideSnippet", () => {
  it("points each client at this server, with a placeholder token", () => {
    for (const { id } of GUIDE_CLIENTS) {
      const snippet = guideSnippet(id, "https://pingo.test/api");
      expect(snippet).toContain(
        id === "rest"
          ? "https://pingo.test/api/v1/"
          : "https://pingo.test/api/mcp",
      );
      expect(snippet).toContain("Authorization: Bearer pgo_YOUR_TOKEN");
    }
  });
});
